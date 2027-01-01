import test from "node:test";
import assert from "node:assert/strict";
import { cleanGuestAttachments } from "../lib/supabase/attachment-cleanup.ts";
import { acceptsWorkflowRun, buildsFromRun } from "../lib/github/webhook.ts";

function cleanupFixture(total, bad = 0) {
  const queue = new Map();
  for (let i = 0; i < total; i++) {
    const id = String(i).padStart(3, "0");
    queue.set(id, { attachment_id: id, project_id: "p", queued_at: new Date(Date.now() - 5000).toISOString(),
      storage_path: (i < bad ? "other/" : "p/") + id + "/file" });
  }
  const removed = [];
  const pending = () => [...queue.values()].filter(r => !r.quarantined_at);
  const db = {
    rpc(name, args) {
      if (name === "ack_attachment_cleanup") {
        if (db.failAck) return { error: Error("ack") };
        args.p_ids.forEach(id => queue.delete(id));
        return { data: 0 };
      }
      assert.equal(name, "pending_attachment_cleanup");
      return { data: pending().slice(0, 500) };
    },
    from: () => ({
      select: () => ({ is: () => ({ order: () => ({ limit: () => ({ data: pending().slice(0,1), count: pending().length }) }) }) }),
      update: values => ({ in: (_, ids) => { ids.forEach(id => Object.assign(queue.get(id), values)); return {}; } }),
    }),
    storage: { from: () => ({ remove: paths => {
      assert.ok(paths.length <= 100);
      if (db.failStorage) return { error: Error("retry") };
      removed.push(...paths);
      return {};
    } }) },
  };
  return { db, queue, removed };
}

test("첨부 정리는 잘못된 경로를 격리하고 다음 페이지까지 처리한다", async () => {
  const { db, queue, removed } = cleanupFixture(102, 1);
  assert.deepEqual(await cleanGuestAttachments(db), { processed: 101, failed: 0, quarantined: 1, remaining: 0, oldestWaitSeconds: 0 });
  assert.deepEqual([...queue.keys()], ["000"]);
  assert.equal(queue.get("000").quarantine_reason, "invalid_path");
  assert.equal(new Set(removed).size, 101);
  assert.ok(removed.every(path => path.startsWith("p/")));
});

test("Q05 · 정상 501건과 선두 오류 500건 모두 두 번 이내에 처리", async () => {
  for (const bad of [0, 500]) {
    const { db, removed } = cleanupFixture(501, bad);
    const first = await cleanGuestAttachments(db);
    assert.equal(first.remaining, 1);
    assert.ok(first.oldestWaitSeconds >= 4);
    assert.equal(first.quarantined, bad);
    assert.equal(first.failed, 0);
    assert.equal((await cleanGuestAttachments(db)).processed, 1);
    assert.equal(removed.length, 501 - bad);
    assert.ok(removed.every(path => path.startsWith("p/")));
  }
});

test("Q05 · 참조 중인 파일은 보존하고 삭제 실패와 확인 유실은 재처리", async () => {
  const { db, queue, removed } = cleanupFixture(2);
  queue.get("000").in_use = true;
  db.failStorage = true;
  assert.equal((await cleanGuestAttachments(db)).failed, 1);
  assert.equal(queue.get("000").quarantine_reason, "in_use");
  db.failStorage = false;
  db.failAck = true;
  assert.equal((await cleanGuestAttachments(db)).failed, 1);
  db.failAck = false;
  assert.equal((await cleanGuestAttachments(db)).remaining, 0);
  assert.deepEqual(removed, ["p/001/file", "p/001/file"]);
});

test("빌드 수집은 실패한 실행, 다른 브랜치와 만료된 파일을 제외한다", () => {
  const link = { build_source: "artifact", branch_filter: "main", workflow_path: "ci.yml" };
  const run = { path: "ci.yml@main", conclusion: "success", head_branch: "main" };
  const accepts = overrides => acceptsWorkflowRun({ action: "completed", workflow_run: { ...run, ...overrides } }, link);
  assert.equal(accepts({}), true);
  assert.equal(accepts({ conclusion: "failure" }), false);
  assert.equal(accepts({ head_branch: "test" }), false);
  assert.equal(accepts({ path: "other.yml" }), false);
  const rows = buildsFromRun(run, [{ id: 1, expired: true }, { id: 2, expired: false }], link);
  assert.deepEqual(rows.map(row => row.github_artifact_id), [2]);
});

test("Q05 · 499건과 500건은 한 번에 모두 처리", async () => {
  for (const size of [499, 500]) {
    const { db, removed } = cleanupFixture(size);
    const result = await cleanGuestAttachments(db);
    assert.equal(result.remaining, 0);
    assert.equal(result.processed, size);
    assert.equal(removed.length, size);
  }
});
