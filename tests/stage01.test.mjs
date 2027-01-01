import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

// Load the real repositories/route with isolated collaborators. No live secrets or network.
const require = createRequire(import.meta.url);
function load(file, imports = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL("../" + file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const scope = { fetch: () => { throw Error("unexpected network"); }, process: { env: {} }, ...globals };
  new Function("exports", "require", ...Object.keys(scope), code)(
    exports, name => imports[name] ?? require(name), ...Object.values(scope));
  return exports;
}

for (const length of [31, 61]) test("Q07 · 같은 시각 알림 " + length + "건", async () => {
  const { listNotifications } = load("lib/supabase/repositories/notifications.ts", {
    "./users": { fetchUsersById: async () => new Map(), uniqueIds: () => [] },
  });
  const rows = Array.from({ length }, (_, i) => ({ id: String(length-i).padStart(3,"0"), created_at: "2026-12-31T00:00:00Z" }));
  const db = { from() {
    let limit, before;
    const order = [];
    return {
      select() { return this; }, eq() { return this; },
      order(field, opts) { assert.equal(opts.ascending, false); order.push(field); return this; },
      limit(n) { limit = n; return this; },
      or(expr) { before = expr.match(/^created_at\.lt\.(.+),and\(created_at\.eq\.\1,id\.lt\.(\d+)\)$/)[2]; return this; },
      then(resolve) {
        assert.deepEqual(order, ["created_at", "id"]);
        resolve({ data: rows.filter(r => !before || r.id < before).slice(0, limit) });
      },
    };
  }};
  const all = [];
  while (all.length < length) {
    const page = await listNotifications(db, "user", { before: all.at(-1) });
    assert.ok(page.length > 0);
    all.push(...page);
  }
  assert.deepEqual(all.map(r => r.id), rows.map(r => r.id));
});

function mailFixture(failure = 503) {
  const batches = [], rows = [], calls = [];
  const metrics = [];
  const service = {
    rpc: async (name, args) => {
      if (name === "list_notification_digest") return { data: rows.filter(r => !batches.some(b => b.review_at && b.notification_ids.includes(r.notification_id))) };
      if (name === "filter_pending_notification_digest_ids") return { data: args.p_ids };
      if (name === "claim_notification_digest_batch") {
        if (batches.some(b => b.notification_ids.includes(args.p_ids[0]))) return { data: [] };
        const batch = { id: args.p_ids[0], notification_ids: args.p_ids, lease_until: null, review_at: null };
        batches.push(batch);
        return { data: [batch] };
      }
      if (name === "finish_notification_digest_batch") {
        batches.splice(batches.findIndex(b => b.id === args.p_id), 1);
        for (const id of args.p_sent_ids) rows.splice(rows.findIndex(r => r.notification_id === id), 1);
        return { data: true };
      }
      return { data: 0 };
    },
    from(name) {
      assert.equal(name, "notification_digest_batches");
      return {
        select: () => ({
          is: () => ({ order: () => ({ data: batches.filter(b => !b.review_at) }) }),
          not: () => ({ count: batches.filter(b => b.review_at).length }),
        }),
        update(values) {
          const match = {};
          function commit() {
            const batch = batches.find(b => Object.entries(match).every(([k,v]) => b[k] === v));
            if (!batch || (values.lease_until && Date.parse(batch.lease_until) > Date.now())) return { data: null };
            Object.assign(batch, values);
            return { data: { ...batch } };
          }
          return {
            eq(k,v) { match[k] = v; return this; }, is(k,v) { return this.eq(k,v); },
            or() { return this; }, select() { return this; }, single: commit, maybeSingle: commit,
            then(resolve) { resolve(commit()); },
          };
        },
      };
    },
  };
  const env = { CRON_SECRET: "fixture", RESEND_API_KEY: "fixture", NOTIFICATION_EMAIL_FROM: "qa@example.invalid" };
  const { GET } = load("app/api/cron/notification-digest/route.ts", {
    "@/lib/operations": {recordRun:async (_, ...args) => metrics.push(args)},
    "@/lib/supabase/service": { tryCreateServiceSupabaseClient: () => service },
    "@/lib/supabase/attachment-cleanup": { cleanGuestAttachments: async () => ({ remaining: 1, failed: 0 }) },
    "@/lib/notifications": { describeNotification: row => row.taskTitle, notificationHref: () => "/" },
    "next/server": { NextResponse: { json: (body, options) => ({ ...options, ...body }) } },
  }, {
    process: { env }, console: { log() {}, error() {}, warn() {} },
    fetch: async (_, request) => {
      calls.push(request.headers["Idempotency-Key"]);
      if (calls.length === 1 && failure === "timeout") throw Error("timeout");
      return calls.length === 1 ? { ok: false, status: failure } : { ok: true };
    },
  });
  return {
    batches, rows, calls, metrics,
    add: id => rows.push({ notification_id: id, user_id: id, task_title: "test", email: id+"@example.invalid",
      project_name: "project", recipient_name: "QA", created_at: "2026-12-31T00:00:00Z" }),
    run: () => GET({ headers: { get: () => "Bearer fixture" }, nextUrl: { origin: "https://example.invalid" } }),
  };
}

test("Q04 · 503 이후 다음날 미확정 건은 격리하고 신규 건만 발송", async () => {
  const f = mailFixture();
  f.add("old");
  assert.equal((await f.run()).status, 500);
  assert.deepEqual(f.metrics.at(-1),["mail",0,0,"uncertain",0]);
  f.batches[0].attempted_at = new Date(Date.now() - 86400000).toISOString();
  f.add("fresh");
  const second = await f.run();
  assert.equal(second.email.emailed, 1);
  assert.deepEqual(f.metrics.at(-1),["mail",1,0,null,1]);
  assert.equal(second.email.reviewPending, 1);
  assert.equal(second.status, 200);
  assert.equal((await f.run()).status, 200);
  assert.deepEqual(f.calls, ["squaddesk-digest/old", "squaddesk-digest/fresh"]);
  assert.ok(f.batches[0].review_at);
});

test("Q04 · 메시지가 같으면 동일 키로 재시도하고 변경 시 보류", async () => {
  for (const changed of [true, false]) {
    const f = mailFixture();
    f.add("old");
    await f.run();
    if (changed) f.rows[0].task_title = "edited";
    assert.equal((await f.run()).status, 200);
    assert.equal(f.calls.length, changed ? 1 : 2);
    assert.equal(f.batches.length, changed ? 1 : 0);
    if (!changed) assert.equal(f.calls[0], f.calls[1]);
  }
});

test("Q01 · 저장 중 1.7초 지연과 닫기, 다른 항목 진입, 삭제 실패 시 폼 보존", async () => {
  let index = 0;
  const slots = [];
  const { useWorkEditor } = load("lib/hooks/use-work-editor.ts", {
    react: {
      useState(initial) {
        const slot = index++;
        if (!(slot in slots)) slots[slot] = initial;
        return [slots[slot], value => { slots[slot] = value; }];
      },
      useRef(initial) { return slots[index++] ??= { current: initial }; },
      useEffect() {}, useCallback: fn => fn,
    },
  });
  function render() { index = 0; return useWorkEditor(); }
  const form = { id: "a", title: "작성 중" };
  render().setFormState(form);
  const saving = render().submit(async () => {
    await new Promise(resolve => setTimeout(resolve, 1700));
    throw Error("retry");
  });
  assert.equal(render().setFormState(null), false);
  assert.equal(render().setFormState({ id: "b" }), false);
  await assert.rejects(saving, /retry/);
  assert.equal(render().formState, form);
  assert.equal(render().setFormState(null), false);
  assert.equal(render().discardDialog.open, true);
  render().discardDialog.onCancel();
  assert.equal(render().discardDialog.open, false);
  assert.equal(render().formState, form);
  render().setIsDeleteConfirmOpen(true);
  await render().submit(async () => { throw Error("delete failed"); }, true);
  assert.equal(render().isDeleteConfirmOpen, true);
  assert.equal(render().deleteError, "delete failed");
  assert.equal(render().formState, form);
  await render().submit(async () => {}, true);
  assert.equal(render().formState, null);
});

test("Q01 · 작업과 버그에서 생성 응답 유실과 두 번째 첨부 실패 후 원본·성공 파일 재사용", async () => {
  for (const kind of ["task", "bug"]) {
    const records = new Map(), files = new Map(), uploads = [];
    let lost = true, failed = false;
    const db = {
      from(table) {
        if (table === "attachments") return {
          select() { return this; }, eq() { return this; },
          then(resolve) { resolve({ data: [...files.values()] }); },
          insert(row) { files.set(row.id, row); return {}; },
        };
        assert.equal(table, kind + "s");
        let write = false;
        return {
          upsert(row) {
            write = true;
            if (!records.has(row.id)) records.set(row.id, { ...row, updated_at: "time" });
            return this;
          },
          select() { return this; }, eq() { return this; },
          maybeSingle() {
            if (lost) { lost = false; return { error: Error("response lost") }; }
            return { data: write ? null : [...records.values()][0] };
          },
        };
      },
    };
    class Upload {
      constructor(file, options) { this.file = file; this.options = options; }
      async findPreviousUploads() { return []; }
      start() {
        uploads.push(this.file.name);
        if (this.file.name === "b.txt" && !failed) {
          failed = true;
          this.options.onError(Error("retry"));
        } else this.options.onSuccess();
      }
    }
    const attachments = load("lib/supabase/repositories/attachments.ts", {
      "tus-js-client": { Upload },
      "../client": { browserSessionSignal: new AbortController().signal },
      "@/lib/supabase/hooks/project-cache": { createProjectCache: () => new Map() },
      "@/lib/upload-progress": { clearUploadProgress() {}, setUploadActive() {} },
      "@/components/kanban/attachment-icon": { inferAttachmentKind: () => "other" },
      "../env": { getSupabaseEnv: () => ({ url: "https://example.invalid" }) },
    });
    const repo = load("lib/supabase/repositories/" + kind + "s.ts", {
      "./attachments": attachments, "./users": {}, "../mappers": {}, "@/lib/format": {},
      "./save-retry": load("lib/supabase/repositories/save-retry.ts"),
    });
    const save = kind === "task" ? repo.saveTask : repo.saveBug;
    const input = { title: "sample", priority: "High", status: "Open", severity: "High", location: "menu",
      attachments: [{ id: "a" }, { id: "b" }] };
    const pending = new Map(input.attachments.map(({id}) => [id, new File(["qa"], id + ".txt")]));
    const state = { knownAttachments: new Set() };
    const attempt = () => save(db, "project", "user", input, pending, state);
    await assert.rejects(attempt(), /response lost/);
    await assert.rejects(attempt(), /b.txt/);
    await attempt();
    assert.equal(records.size, 1);
    assert.equal(files.size, 2);
    assert.deepEqual(uploads, ["a.txt", "b.txt", "b.txt"]);
  }
});

test("Q04 · 408, 409, 시간 초과 후 선점 유지, 중복 실행 및 자격 상실", async () => {
  for (const failure of [408, 409, "timeout"]) {
    const f = mailFixture(failure);
    f.add("old");
    assert.equal((await f.run()).status, 500);
    f.batches[0].lease_until = new Date(Date.now() + 120000).toISOString();
    assert.equal((await f.run()).email.emailed, 0);
    f.batches[0].lease_until = null;
    f.rows.pop();
    assert.equal((await f.run()).email.reviewPending, 1);
    assert.equal(f.batches[0].review_reason, "ineligible");
    assert.equal(f.calls.length, 1);
  }
  const f = mailFixture();
  f.add("old");
  await f.run();
  const retry = await Promise.all([f.run(), f.run()]);
  assert.deepEqual(retry.map(r => r.email.emailed).sort(), [0, 1]);
  assert.equal(f.calls.length, 2);
});

test("Q06 · 설정·서명·본문 실패 구분, 설치별 조회 및 중지·복구 수신", async () => {
  const hooks = load("lib/github/webhook.ts");
  const { createHmac } = require("node:crypto");
  let configured = false;
  const queries = [], updates = [], metrics = [];
  const service = {
    rpc(name, args) { queries.push([name, args]); return { data: [] }; },
    from(name) { return { update: row => ({ eq: (_, id) => { updates.push({ name, row, id }); return {}; } }) }; },
  };
  const { POST } = load("app/api/github/webhook/route.ts", {
    "@/lib/operations": {recordRun:async (_, ...args) => metrics.push(args)},
    "@/lib/github/webhook": hooks,
    "@/lib/github/app-auth": { invalidateInstallationToken() {}, getGitHubAppEnv() {
      if (!configured) throw Error("fixture only");
      return { webhookSecret: "test" };
    } },
    "@/lib/github/builds-store": {}, "@/lib/github/api": {},
    "@/lib/supabase/service": { tryCreateServiceSupabaseClient: () => service },
    "next/server": { NextResponse: { json: (body, options) => ({ ...options, ...body }) } },
  }, { console: { log() {}, error() {} } });
  const send = (type, body, signed = true) => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    const signature = "sha256=" + createHmac("sha256", "test").update(text).digest("hex");
    return POST({ text: () => text, headers: { get: name => name === "x-github-event" ? type : signed ? signature : null } });
  };
  assert.equal((await send("ping", {})).status, 503);
  configured = true;
  assert.equal((await send("workflow_run", "{", false)).status, 401);
  assert.equal(metrics.length, 0);
  assert.equal((await send("workflow_run", "{")).status, 400);
  assert.deepEqual(metrics.at(-1),["webhook",0,1,"invalid_payload"]);
  assert.equal((await send("workflow_run", {})).status, 400);
  const ref = { repository: { id: 4, full_name: "test/demo" }, installation: { id: 5 } };
  assert.equal((await send("workflow_run", { ...ref, action: "completed",
    workflow_run: { id: 6, path: "ci.yml", conclusion: "success" } })).status, 200);
  assert.deepEqual(queries, [["active_build_links", { p_repo_id: 4, p_installation_id: 5 }]]);
  assert.deepEqual(metrics.at(-1),["webhook",0,0,null]);
  for (const action of ["suspend", "unsuspend"]) assert.equal((await send("installation", { ...ref, action })).status, 200);
  assert.ok(updates[0].row.suspended_at);
  assert.equal(updates[1].row.suspended_at, null);
});

test("Q03 · 세션 만료, 계정 변경, 멤버 제거, 복원 시 이전 화면과 연결 정리", async () => {
  for (const reason of ["logout", "changed", "removed", "resume", "focus"]) {
    const window = new EventTarget(), document = new EventTarget();
    const calls = [];
    window.location = { href: "https://example.invalid/kanban", replace: path => calls.push(path), reload: () => calls.push("reload") };
    window.setInterval = () => 1;
    window.clearInterval = () => {};
    document.documentElement = { style: {} };
    let auth, revoke;
    const client = {
      auth: {
        onAuthStateChange(fn) { auth = fn; return { data: { subscription: { unsubscribe() {} } } }; },
        getUser: () => ({ data: { user: { id: "a" } } }),
      },
      channel: () => ({ on(_, filter, fn) {
        assert.equal(filter.filter, "user_id=eq.a");
        revoke = fn;
        return { subscribe() {} };
      } }),
      removeChannel() {},
      from: () => ({ select: () => ({ eq: () => ({ abortSignal: () => ({ data: [] }) }) }) }),
    };
    const { watchSession } = load("lib/supabase/session-boundary.ts", {
      "@/lib/recovery/store": load("lib/recovery/store.ts"),
      "@/lib/store/clear-persisted-stores": { clearPersistedStores: () => calls.push("clear") },
      "./client": { getBrowserSupabaseClient: () => client, stopBrowserSession: () => calls.push("stop") },
    }, { window, document, localStorage: { setItem() {}, removeItem() {} } });
    const stop = watchSession("a", ["project"]);
    if (reason === "changed") auth("SIGNED_IN", { user: { id: "b" } });
    if (reason === "logout") auth("SIGNED_OUT", null);
    if (reason === "removed") revoke();
    if (reason === "resume") window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    if (reason === "focus") window.dispatchEvent(new Event("focus"));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(document.documentElement.style.visibility, "hidden");
    assert.deepEqual(calls, ["stop", "clear", reason === "logout" ? "/login" : reason === "resume" ? "reload" : "/"]);
    stop();
  }
});

test("T01 · 로컬 타입 생성만 서버 설정을 생략하고 빌드와 배포에서는 검사", async () => {
  const { default: config } = await import("../next.config.mjs");
  const { PHASE_PRODUCTION_BUILD } = require("next/constants.js");
  const argv = process.argv;
  const env = process.env;
  try {
    process.env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_ci",
      NEXT_PUBLIC_SITE_URL: "https://example.invalid", CRON_SECRET: "fixture",
    };
    process.argv = ["node", "next", "typegen"];
    assert.doesNotThrow(() => config(PHASE_PRODUCTION_BUILD));
    process.argv[2] = "build";
    assert.throws(() => config(PHASE_PRODUCTION_BUILD), /SUPABASE_SERVICE_ROLE_KEY/);
    process.argv[2] = "typegen";
    process.env.VERCEL = "1";
    assert.throws(() => config(PHASE_PRODUCTION_BUILD), /SUPABASE_SERVICE_ROLE_KEY/);
  } finally {
    process.env = env;
    process.argv = argv;
  }
});
