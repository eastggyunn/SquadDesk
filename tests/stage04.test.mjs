import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(name, imports = {}, globals = {}) {
  const source = readFileSync(new URL("../lib/" + name + ".ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", ...Object.keys(globals), js)(
    exports, id => imports[id] ?? require(id), ...Object.values(globals));
  return exports;
}

const routes = load("supabase/redirect");
test("Q15 · 복구 후 초대 복귀는 내부 초대 토큰 경로만 허용", () => {
  assert.equal(routes.recoveryDestination("/invite/qa-04_A"), "/invite/qa-04_A");
  for (const value of [null, [], "//external", "/invite/../login", "/invite/%2F", "/invite/test?to=other", "/auth/callback", "/invite/test#x"]) {
    assert.equal(routes.recoveryDestination(value), "/");
  }
});

function authFixture() {
  const cookies = new Map(), used = new Set(), calls = [];
  let now = Date.now();
  const jar = {
    get: name => cookies.get(name), has: name => cookies.has(name),
    set(name, value, options) {
      if (options.maxAge === 0) cookies.delete(name);
      else cookies.set(name, { value, ...options });
    },
  };
  const user = { id: "qa" };
  const auth = {
    resetPasswordForEmail(email, { redirectTo }) {
      calls.push(redirectTo);
      return email === "new@example.invalid" ? { error: { status: 400 } } : {};
    },
    verifyOtp({ type, token_hash }) {
      if (type !== "recovery" || used.has(token_hash)) return { error: true };
      used.add(token_hash);
      return { data: { user, session: { refresh_token: "qa-only" } } };
    },
    refreshSession({ refresh_token }) {
      return refresh_token === "qa-only" ? { data: { user, session: {} } } : { error: true };
    },
    updateUser() { calls.push("change"); return { data: { user } }; },
    signOut: async ({ scope }) => calls.push(scope),
  };
  const actions = load("supabase/password-recovery", {
    "next/headers": { cookies: () => jar }, "./redirect": routes,
    "./env": { isSupabaseConfigured: () => true, getSupabaseEnv: () => ({}) },
    "@supabase/supabase-js": { createClient: () => ({ auth }) },
  }, { process: { env: {
    NEXT_PUBLIC_SITE_URL: "https://example.invalid",
    RECOVERY_SESSION_SECRET: Buffer.alloc(32, 71).toString("base64"),
  } }, Date: { now: () => now } });
  return { ...actions, calls, cookies, expire: () => { now += 600001; } };
}

test("Q15 · 가입 여부와 무관한 안내, 중복 방지, 복구 전용 주소", async () => {
  for (const email of ["new@example.invalid", "old@example.invalid"]) {
    const qa = authFixture();
    assert.equal(await qa.requestRecovery(email, "/invite/team"), "sent");
    assert.equal(await qa.requestRecovery(email, "/invite/team"), "wait");
    assert.deepEqual(qa.calls, ["https://example.invalid/reset-password?redirectTo=%2Finvite%2Fteam"]);
  }
});

test("Q15 · Supabase 기본 메일의 코드는 최초 요청 브라우저의 PKCE로 한 번만 교환", async () => {
  const {createHash,randomUUID} = require("node:crypto");
  const store = new Map();
  const jar = {get:k=>store.get(k), has:k=>store.has(k),
    set(k,value,options) { if(options.maxAge===0) store.delete(k); else store.set(k,{value,...options}); }};
  const code = randomUUID();
  const user = {id:randomUUID(),is_anonymous:false};
  let challenge, exchanges=0;
  const transport = async (url, init) => {
    const endpoint = new URL(url);
    const body = init.body && JSON.parse(init.body);
    if (endpoint.pathname.endsWith("/recover")) {
      assert.equal(body.code_challenge_method,"s256");
      challenge = body.code_challenge;
      return Response.json({});
    }
    if (endpoint.searchParams.get("grant_type")==="pkce") {
      exchanges++;
      assert.equal(body.auth_code,code);
      assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"),challenge);
      return Response.json({access_token:"local-only",refresh_token:"test-only",expires_in:3600,user});
    }
    throw Error("Unexpected request");
  };
  const qa = load("supabase/password-recovery", {
    "next/headers": {cookies:()=>jar}, "./redirect": routes,
    "./env": {isSupabaseConfigured:()=>true,getSupabaseEnv:()=>({url:"https://example.invalid",anonKey:"test"})},
  }, {fetch:transport,process:{env:{
    NEXT_PUBLIC_SITE_URL:"https://example.invalid", RECOVERY_SESSION_SECRET:Buffer.alloc(32,66).toString("base64"),
  }}});
  assert.equal(await qa.requestRecovery("qa@example.invalid","/invite/team"),"sent");
  assert.ok(challenge);
  const pending = store.get("sd-recovery-pkce");
  assert.ok(pending.httpOnly && pending.path==="/reset-password" && pending.value.length<3800);
  store.delete("sd-recovery-pkce");
  assert.equal(await qa.verifyRecovery(code,"/","code"),null);
  store.set("sd-recovery-pkce",{...pending,value:"broken"});
  assert.equal(await qa.verifyRecovery(code,"/","code"),null);
  assert.equal(exchanges,0);
  store.set("sd-recovery-pkce",pending);
  assert.ok((await qa.verifyRecovery(code,"/","code"))?.flow);
  assert.ok(store.has("sd-password-recovery") && !store.has("sd-recovery-pkce"));
  assert.equal(await qa.verifyRecovery(code,"/","code"),null);
  assert.equal(exchanges,1);
});

test("Q15 · 일반 세션·다른 탭의 흐름·만료·취소·재사용 차단, 완료 후 복구 쿠키 제거", async () => {
  const form = new FormData();
  form.set("password", "sample123");
  form.set("confirm", "sample123");
  for (const scenario of ["cancel", "expire", "change"]) {
    const qa = authFixture();
    assert.equal((await qa.finishRecovery("none", form)).status, "expired");
    const hash = "a".repeat(64);
    const { flow } = await qa.verifyRecovery(hash, "/invite/team");
    assert.equal(await qa.verifyRecovery(hash, "/"), null);
    const [cookie] = qa.cookies.values();
    assert.ok(cookie.httpOnly && cookie.path === "/reset-password" && !cookie.value.includes("qa-only"));
    assert.equal((await qa.finishRecovery("another", form)).status, "expired");
    if (scenario === "expire") qa.expire();
    const result = await qa.finishRecovery(flow, scenario === "cancel" ? null : form);
    assert.equal(result.status, { cancel: "cancelled", change: "changed", expire: "expired" }[scenario]);
    assert.deepEqual(qa.calls, scenario === "cancel" ? ["local"] : scenario === "change" ? ["change", "local"] : []);
    assert.equal((await qa.finishRecovery(flow, form)).status, "expired");
    if (scenario !== "expire") assert.equal(qa.cookies.size, 0);
  }
});

function tab() {
  const data = new Map();
  const sessionStorage = {
    get length() { return data.size; }, key: i => [...data.keys()][i],
    getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k),
  };
  return { data, reload: () => load("recovery/store", {}, { sessionStorage }) };
}

const draft = { key: "a:p:doc", user: "a", project: "p", kind: "document", target: "doc", stage: "body",
  files: [], modified: 1, draft: { content: { title: "개인 제목", body: "문서 초안" },
    base: { updatedAt: "v1", content: { title: "문서", body: "원문" } } } };

test("Q16 · 만료 후 본인만 복구, 권한 회수·계정 교체·명시 로그아웃 시 삭제", () => {
  for (const action of ["changed", "revoked", "logout"]) {
    const { data, reload } = tab();
    const s = reload();
    s.unlockRecovery("a", ["p"]);
    s.putRecovery(draft);
    s.lockRecovery();
    assert.equal(s.recoverySnapshot().length, 0);
    assert.equal(data.size, 1);
    s.putRecovery({ ...draft, key: "late" });
    s.unlockRecovery("a", ["p"]);
    assert.deepEqual(s.recoverySnapshot(), [draft]);
    if (action === "logout") s.lockRecovery(true);
    else s.unlockRecovery(action === "changed" ? "b" : "a", action === "changed" ? ["p"] : []);
    assert.equal(s.recoverySnapshot().length, 0);
    assert.equal(data.size, 0);
  }
});

const cache = { createProjectCache: () => new Map() };
test("Q16 · 채팅 스레드와 첨부 재선택, 다시 열어도 전송되지 않고 다른 기록은 유지", () => {
  const { reload, data } = tab();
  const composer = storage => load("chat-composer", {
    "@/lib/supabase/hooks/project-cache": cache, "@/lib/recovery/store": storage,
  });
  const s = reload();
  s.unlockRecovery("a", ["p"]);
  s.putRecovery(draft);
  const key = JSON.stringify(["a", "p", "channel", "thread"]);
  const file = new File(["binary-sample"], "sample.txt", { lastModified: 7 });
  composer(s).editDraft(key, { text: "미전송", files: [{ file, attachment: { id: "f", kind: "other" } }] });
  assert.ok(![...data.values()].join("").includes("binary-sample"));
  const next = reload();
  next.unlockRecovery("a", ["p"]);
  const c = composer(next), entry = next.getRecovery(key);
  assert.equal(c.getDraft(key).missing.length, 1);
  assert.equal(c.getDraft(key).text, "미전송");
  assert.equal(entry.thread, "thread");
  assert.equal(next.reselectFile(entry, "f", new File([], "wrong.txt")), false);
  assert.equal(next.reselectFile(entry, "f", file), true);
  const restored = c.getDraft(key);
  assert.equal(restored.files[0].file, file);
  assert.equal(restored.requestId, entry.requestId);
  assert.equal(next.recoverySnapshot().length, 2);
  c.finishSend(key, restored);
  assert.deepEqual(next.recoverySnapshot(), [draft]);
  next.discardRecovery(draft.key);
  assert.equal(data.size, 0);
});

function repositories(db) {
  const save = load("supabase/repositories/save-retry");
  const modules = { "./save-retry": save, "./users": {}, "../mappers": {}, "@/lib/format": {},
    "./attachments": { async syncAttachments(_, ctx, attachments, pending, known, done) {
      for (const a of attachments) {
        if (db.files.has(a.id)) continue;
        assert.ok(pending.has(a.id));
        if (a.id === "b" && db.fail) throw Error("두 번째 파일 실패");
        db.files.set(a.id, a);
        known.add(a.id);
        done(a.id);
      }
    } } };
  const tasks = load("supabase/repositories/tasks", modules);
  const bugs = load("supabase/repositories/bugs", modules);
  const check = load("recovery/check", {
    "@/lib/supabase/client": { getBrowserSupabaseClient: () => db },
    "@/lib/supabase/env": { isSupabaseConfigured: () => true },
    "@/lib/supabase/repositories/tasks": tasks, "@/lib/supabase/repositories/bugs": bugs,
    "@/lib/supabase/repositories/save-retry": save,
    "@/lib/supabase/mappers": { mapAttachmentRowToAttachment: a => a },
    "@/lib/store/documents-store": {}, "@/lib/store/chat-store": {}, "@/lib/mock-messages": {},
  });
  return { ...tasks, ...bugs, ...check };
}

test("Q16 · 이전 문서 초안 이전 및 충돌·응답 유실·삭제 판별", async () => {
  const { data, reload } = tab();
  data.set("squaddesk:draft:" + draft.key, JSON.stringify(draft.draft));
  const s = reload();
  s.unlockRecovery("a", ["p"]);
  assert.equal(data.has("squaddesk:draft:" + draft.key), false);
  const [item] = s.recoverySnapshot();
  let doc = { title: "서버 변경", body: "서버 본문", updated_at: "v2" };
  const { checkRecovery } = repositories({
    from(table) { return {
      select() { return this; }, eq() { return this; },
      maybeSingle() { return { data: table === "project_members" ? {} : doc }; },
    }; },
  });
  const result = await checkRecovery(item);
  assert.equal(result.status, "changed");
  assert.match(result.latest, /서버 본문/);
  doc = { ...draft.draft.content, updated_at: "v3" };
  assert.equal((await checkRecovery(item)).status, "complete");
  doc = null;
  assert.equal((await checkRecovery(item)).status, "missing");
  assert.equal(s.recoverySnapshot()[0].draft.content.body, "문서 초안");
});

for (const kind of ["task", "bug"]) test("Q16 · " + kind + " 본문 1회 및 실패한 두 번째 파일만 복원, 변경·삭제 구분", async () => {
  const db = { files: new Map(), fail: true, writes: 0, row: null, allowed: true,
    auth: { getUser: () => ({ data: { user: { id: "a" } } }) },
    from(name) {
      return {
        upsert(row) { db.writes++; db.row = { ...row, updated_at: "v1" }; return this; },
        select() { return this; }, eq() { return this; },
        maybeSingle() { return { data: name === "project_members" ? (db.allowed ? {} : null) : db.row }; },
        then(resolve) { resolve({ data: [...db.files.values()] }); },
      };
    },
  };
  const { saveTask, saveBug, checkRecovery } = repositories(db);
  const { reload } = tab();
  function boot() {
    const s = reload();
    s.unlockRecovery("a", ["p"]);
    const work = load("recovery/work", { "./store": s, "@/lib/supabase/hooks/project-cache": cache });
    return { ...s, ...work };
  }
  const s = boot();
  const attachments = ["a", "b"].map(id => ({ id, name: id + ".txt", kind: "other" }));
  const input = { title: "qa", status: "Open", location: "test", severity: "High", priority: "High", attachments };
  const files = new Map(attachments.map(a => [a.id, new File(["qa"], a.name)]));
  const state = s.savedTarget();
  const attempt = s.trackSave("a", "p", state, { kind, input }, files);
  const save = kind === "task" ? saveTask : saveBug;
  await assert.rejects(save(db, "p", "a", input, files, state), /두 번째/);
  attempt.failed();
  const second = boot();
  const [entry] = second.recoverySnapshot();
  assert.deepEqual(entry.files.map(f => f.id), ["b"]);
  assert.equal(entry.stage, "attachment");
  const row = db.row;
  db.row = { ...row, title: "다른 변경", updated_at: "v2" };
  assert.equal((await checkRecovery(entry)).status, "changed");
  db.row = null;
  assert.equal((await checkRecovery(entry)).status, "missing");
  db.row = row;
  db.allowed = false;
  assert.equal((await checkRecovery(entry)).status, "denied");
  db.allowed = true;
  const { work } = await checkRecovery(entry);
  assert.equal(work.target, row.id);
  assert.equal(second.reselectFile(entry, "b", files.get("b")), true);
  const recovered = second.savedTarget(undefined, work);
  const pending = second.recoveryFiles(entry.key);
  const retry = second.trackSave("a", "p", recovered, { kind, input: work.input }, pending);
  db.fail = false;
  await save(db, "p", "a", work.input, pending, recovered);
  retry.success();
  assert.equal(second.recoverySnapshot().length, 0);
  assert.equal(db.writes, 1);
  assert.deepEqual([...db.files.keys()], ["a", "b"]);
});
