import test from "node:test";
import assert from "node:assert/strict";
import { cleanGuestAttachments } from "../lib/supabase/attachment-cleanup.ts";
import { acceptsWorkflowRun, buildsFromRun } from "../lib/github/webhook.ts";

test("첨부 정리는 잘못된 경로를 남기고 다음 페이지까지 처리한다", async () => {
  const queue = new Map();
  for (let i = 0; i <= 101; i++) {
    const id = String(i).padStart(3, "0");
    queue.set(id, { attachment_id: id, project_id: "p", storage_path: i ? `p/${id}/file` : "other/000/file" });
  }
  const removed = [];
  const db = {
    from: () => ({
      select: (_, options) => options?.head ? { count: queue.size } : {
        order: () => ({ limit: size => {
          const page = cursor => ({ data: [...queue.values()].filter(r => r.attachment_id > cursor).slice(0, size) });
          return { ...page(""), gt: (_, cursor) => page(cursor) };
        } }),
      },
      delete: () => ({ in: (_, ids) => { ids.forEach(id => queue.delete(id)); return {}; } }),
    }),
    storage: { from: () => ({ remove: paths => { removed.push(...paths); return {}; } }) },
  };
  assert.deepEqual(await cleanGuestAttachments(db), { processed: 101, skipped: 1, remaining: 1 });
  assert.deepEqual([...queue.keys()], ["000"]);
  assert.equal(new Set(removed).size, 101);
  assert.ok(removed.every(path => path.startsWith("p/")));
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
