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

const repo = name => "lib/supabase/repositories/" + name + ".ts";
const passthrough = x => x;
const documents = load(repo("documents"), { "../mappers": { mapDocumentRowToDocument: passthrough } });

test("Q13 · 503과 세션 종료, 실제 빈 프로젝트 목록 구분", async () => {
  let status = 503;
  const db = {
    auth: { getUser: async () => status === 401 ? { data: {}, error: { status } } : { data: { user: { id: "a" } } } },
    from: () => ({
      select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: { id: "a" } }),
      then(resolve) { resolve(status === 503 ? { error: { status } } : { data: [] }); },
    }),
  };
  const { getCurrentUser } = load("lib/supabase/current-user.ts", {
    "server-only": {}, "./server": { tryCreateServerSupabaseClient: async () => db },
    "./mappers": { mapUserRowToAssignee: passthrough }, "./repositories/users": load(repo("users")),
  });
  await assert.rejects(getCurrentUser(), /load/);
  status = 401;
  await assert.rejects(getCurrentUser(), /session/);
  status = 200;
  assert.deepEqual((await getCurrentUser()).projects, []);
});

test("Q08·14 · 프로젝트명 50/51자, 공백과 중복, 가입 주소 누락, 초대 복귀", async () => {
  const { validateProjectName: validate } = load(repo("projects"));
  assert.equal(validate("이".repeat(50), []), null);
  for (const value of ["   ", "이".repeat(51), "   Squad   Desk"]) assert.ok(validate(value, ["squad desk"]));
  const env = {};
  let url;
  const { signup } = load("lib/supabase/auth-actions.ts", {
    "next/navigation": {}, "./server": { tryCreateServerSupabaseClient: () => ({
      auth: { signUp(args) { url = args.options.emailRedirectTo; return { data: { session: null, user: { identities: [{}] } } }; } },
    }) }, "./auth-errors": {}, "./redirect": load("lib/supabase/redirect.ts"),
  }, { process: { env } });
  const data = new FormData();
  data.set("email","test@example.invalid");
  data.set("password","test-1234");
  data.set("redirectTo","/invite/abc");
  assert.match((await signup({},data)).error, /주소/);
  env.NEXT_PUBLIC_SITE_URL = "https://example.invalid";
  await signup({},data);
  assert.equal(new URL(url).searchParams.get("redirectTo"), "/invite/abc");
});

test("Q08 · IME 확정과 선택 ID, 동명이인 및 접두사", () => {
  const { isImeComposing } = load("lib/ime.ts");
  const { moveMentions, extractMentionedIds } = load("components/chat/mention-popover.tsx");
  assert.equal([{isComposing:true}, {nativeEvent:{keyCode:229}}, {keyCode:13}].filter(e => !isImeComposing(e)).length,1);
  const row = {id:"2", name:"김민", start:0};
  const picked = moveMentions("@김","@김민 ",[],row);
  assert.deepEqual(extractMentionedIds("@김민 ",picked),["2"]);
  assert.deepEqual(extractMentionedIds("@김민수",picked),[]);
  assert.deepEqual(extractMentionedIds("@김민 ",[]),[]);
  assert.deepEqual(extractMentionedIds("네 @김민 ",moveMentions("@김민 ","네 @김민 ",picked)),["2"]);
  assert.deepEqual(moveMentions("@김민 ","@김윤 ",picked),[]);
});

test("Q11 · 문서 충돌 후 한 번 더 변경되면 재저장과 삭제 모두 거절", async () => {
  let row = { id:"doc", project_id:"p", updated_at:"v2" };
  const db = { from() {
    const where = {};
    return {
      update() { return this; }, delete() { return this; }, select() { return this; },
      eq(k,v) { where[k] = v; return this; },
      maybeSingle() { return { data: Object.entries(where).every(([k,v]) => row[k] === v) ? row : null }; },
      single() { return this.maybeSingle().data ? { data: row } : { error: "0 rows" }; },
    };
  }};
  const save = version => documents.updateDocumentContent(db,"p","doc",{title:"old",body:"draft"},version);
  await assert.rejects(save("v1"), err => err.latest.updated_at === "v2");
  row = { ...row, updated_at:"v3" };
  await assert.rejects(save("v2"), err => err.latest.updated_at === "v3");
  await assert.rejects(documents.deleteDocument(db,"p","doc","v2"), /변경/);
  assert.equal((await save("v3")).updated_at,"v3");
});

test("Q12 · 20회 채널 전환과 스레드 분리, 전송 중 새 입력, 계정 변경 정리", () => {
  const cache = load("lib/supabase/hooks/project-cache.ts");
  const { editDraft, getDraft, finishSend } = load("lib/chat-composer.ts", { "@/lib/supabase/hooks/project-cache": cache, "@/lib/recovery/store": load("lib/recovery/store.ts") });
  const file = {};
  editDraft("a", {text:"본문",files:[file]});
  const snapshot = getDraft("a");
  for(let i=0;i<20;i++) {
    editDraft("b", {text:String(i)});
    editDraft("a:thread",{text:"답글"});
    assert.equal(getDraft("a").requestId,snapshot.requestId);
  }
  editDraft("a", {text:"이어서"});
  assert.notEqual(getDraft("a").requestId,snapshot.requestId);
  finishSend("a",snapshot);
  assert.equal(getDraft("a").text,"이어서");
  assert.deepEqual(getDraft("a").files,[]);
  assert.equal(getDraft("a:thread").text,"답글");
  cache.clearProjectCaches();
  assert.equal(getDraft("a:thread").text,"");
});

test("Q12 · 응답 유실 시 원래 전송 ID로 동일 메시지만 복구", async () => {
  const { sendMessage } = load(repo("chat"), {
    "@/lib/format": { formatChatTimestamp: () => "now" }, "../mappers": {}, "./attachments": {}, "./users": {},
  });
  let row;
  const db = { from() {
    const where = {};
    return {
      insert(data) { this.input = data; return this; }, select() { return this; }, eq(k,v) { where[k] = v; return this; },
      single() {
        if (!this.input) return { data: Object.entries(where).every(([k,v]) => row[k] === v) ? row : null };
        if (row) return { error: {code:"23505"} };
        row = this.input;
        return { error: new Error("lost response") };
      },
    };
  }};
  const send = (content,channel="c") => sendMessage(db,"p",channel,"u",{},content,["m"],undefined,"request-id");
  await assert.rejects(send("전송"), /lost/);
  assert.equal((await send("전송")).id,"request-id");
  await assert.rejects(send("다른 내용"), /전송 결과/);
  await assert.rejects(send("전송","other"), /전송 결과/);
});

test("Q09 · 2099년 이동과 오늘 복귀, 각 구간 최대 13개월", () => {
  const g = load("components/schedule/gantt-utils.ts");
  for (const center of [new Date(), new Date(2099,11,31)]) {
    const range = g.getTimelineRange(center);
    assert.equal(g.getPrimaryColumns("month", range).length,13);
    assert.ok(g.getPrimaryColumns("week",range).length <= 397);
    assert.ok(g.getDateX(center,"week",range) > 0);
    assert.ok(g.getSpanLayout("2026-01-01","2099-12-31","span","week",range).width <= g.getTimelineWidth("week",range));
  }
});

test("Q06 · GitHub 권한과 만료 구분, 토큰 무효화, 요청 제한시간", async () => {
  class GitHubApiError extends Error { constructor(status) { super("github"); this.status=status; } }
  const invalidations = [];
  let status;
  const api = load("lib/github/api.ts", {
    "server-only": {}, "./webhook": {}, "./app-auth": {
      getInstallationToken: () => "qa", invalidateInstallationToken: n => invalidations.push(n),
      GITHUB_API:"https://example.invalid", githubHeaders: () => ({}), GitHubApiError,
    },
  }, { fetch: async (_,options) => {
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(null,{status});
  }});
  const access = () => api.hasRepositoryReadAccess(123,{full_name:"demo/app"},1);
  const download = () => api.getDownloadUrl(123,"demo/app",{kind:"artifact",artifactId:123});
  status = 404;
  assert.equal(await access(),false);
  await assert.rejects(download(),{status});
  status = 401;
  await assert.rejects(download(),{status});
  status = 403;
  await assert.rejects(access(),{status});
  assert.deepEqual(invalidations,[123,123]);
  status = 410;
  assert.equal(await download(),null);
});

test("Q06 · 로그인 복귀, 일시 오류·권한 실패 시 만료 기록 없음", async () => {
  let signedIn = false, response, expired = 0;
  const db = {
    auth: { getUser: async () => ({ data: { user: signedIn ? {id:"u"} : null } }) },
    from: table => ({
      select() { return this; }, eq() { return this; }, update() { expired++; return this; },
      maybeSingle() { return { data: table === "builds" ? {id:"b",source:"artifact"} : {connected_by:"u",verified_github_user_id:123} }; },
    }),
  };
  class GitHubApiError extends Error {}
  const { GET } = load("app/api/builds/[id]/download/route.ts",{
    "next/server": { NextResponse:{ redirect: u => u } },
    "@/lib/supabase/server": { tryCreateServerSupabaseClient: () => db },
    "@/lib/supabase/service": { tryCreateServiceSupabaseClient: () => db },
    "@/lib/github/app-auth": { GitHubApiError },
    "@/lib/github/api": {
      getInstalledRepository: () => ({private:true}), hasRepositoryReadAccess: () => response !== false,
      getDownloadUrl: () => { if (response instanceof Error) throw response; return response; },
    },
  });
  const get = () => GET({nextUrl:new URL("https://example.invalid/api/builds/b/download")},{params:{id:"b"}});
  assert.equal((await get()).searchParams.get("redirectTo"),"/api/builds/b/download");
  signedIn = true;
  response = false;
  assert.equal((await get()).searchParams.get("download"),"verification");
  response = new DOMException("timeout","TimeoutError");
  assert.equal((await get()).searchParams.get("download"),"timeout");
  response = Object.assign(new GitHubApiError(), {status:404});
  assert.equal((await get()).searchParams.get("download"),"verification");
  assert.equal(expired,0);
  response = null;
  assert.equal((await get()).searchParams.get("download"),"expired");
  assert.equal(expired,1);
});

test("Q06 · 51번째 빌드 및 다른 프로젝트 제외, 검색 특수문자", async () => {
  const { listProjectBuilds, listLinkableTasks } = load(repo("builds"));
  const rows = Array.from({length:52},(_,i) => ({ id:String(i+1), project_id:i===51?"other":"p", created_at:"same" }));
  let filter;
  const db = {from() {
    let data=rows;
    return {
      select(){return this;}, order(){return this;}, limit(n){ data=data.slice(0,n);return this;},
      eq(k,v){data=data.filter(r=>r[k]===v);return this;}, in(k,v){ data=data.filter(r=>v.includes(r[k]));return this; },
      ilike(k,v){filter=v;return this;}, filter(k,op,v){filter=v;return this;}, then(resolve){resolve({data});},
    };
  }};
  assert.deepEqual((await listProjectBuilds(db,"p",["51","52"])).map(r=>r.id),rows.slice(0,51).map(r=>r.id));
  await listLinkableTasks(db,"p","a%_\\");
  assert.equal(filter,"%a\\%\\_\\\\%");
  await listLinkableTasks(db,"p","a*.");
  assert.equal(filter,"a\\*\\.");
});

test("Q13 · 댓글·연결·버전 이력 499/500/501/1001건과 첨부 ID 대조", async () => {
  const { listTaskComments } = load(repo("task-comments"),{
    "./users": {fetchUsersById: () => new Map()}, "../mappers": { mapTaskCommentRowToTaskComment: passthrough },
  });
  const { listAssetSyncHistory } = load(repo("synced-assets"),{
    "./attachments": {}, "../mappers": {mapAttachmentRowToAttachment: passthrough},
  });
  for (const length of [499,500,501,1001]) {
    const ids = Array.from({length},(_,i) => String(i).padStart(4,"0"));
    const db = { from(table) {
      const desc = table === "asset_syncs";
      const expected = table === "document_task_links" ? ["document_id","task_id"] : ["created_at","id"];
      const order=[];
      let page = desc ? [...ids].reverse() : ids;
      let limit;
      return {
        select(){return this;}, eq(){return this;},
        order(k,opts){order.push(k);assert.equal(opts?.ascending ?? true,!desc);return this;},
        limit(n){limit=n;return this;},
        or(expr){
          const cmp=desc?"lt":"gt";
          const cursor=expr.split(".").at(-1).slice(0,-1);
          assert.equal(expr,expected[0]+"."+cmp+".same,and("+expected[0]+".eq.same,"+expected[1]+"."+cmp+"."+cursor+")");
          page=page.filter(id=>desc?id<cursor:id>cursor);return this;
        },
        in(k,values){assert.ok(values.length<=100);page=values;return this;},
        then(resolve){
          if(table!=="attachments") assert.deepEqual(order,expected);
          resolve({data:page.slice(0,limit).map(id=>({id,task_id:id,attachment_id:id,document_id:"same",created_at:"same"}))});
        },
      };
    }};
    assert.deepEqual((await listTaskComments(db,"t")).map(row=>row.id),ids);
    assert.deepEqual((await documents.listDocumentTaskLinks(db,"p")).map(row=>row.taskId),ids);
    assert.deepEqual((await listAssetSyncHistory(db,"c")).map(row=>row.attachment.id),[...ids].reverse());
  }
});

test("Q13 · 프로필 저장이 확정된 뒤에만 본인 이전 파일 정리", async () => {
  const { updateMyProfile } = load(repo("users"));
  let failed = true;
  const removed = [];
  const db = {from: () => ({
    update(){return this;}, eq(){return this;}, select(){return this;},
    single(){return failed ? {error:Error("failed")} : {data:{avatar_url:"u/avatar-2.png"}};},
  }), storage:{from: () => ({remove(paths){removed.push(...paths);return {};}})}};
  const update = path => updateMyProfile(db,"u",{avatarPath:"u/avatar-2.png",previousAvatarPath:path});
  await assert.rejects(update("u/avatar-1.png"));
  failed = false;
  await update("v/avatar-1.png");
  await update("u/avatar-2.png");
  assert.deepEqual(removed,[]);
  await update("u/avatar-1.png");
  assert.deepEqual(removed,["u/avatar-1.png"]);
});

test("Q13 · 문서 및 빌드 연결 삭제 0건은 쓰기 권한과 최종 상태 재확인", async () => {
  const { unlinkBuild } = load(repo("builds"));
  const calls = [
    db => unlinkBuild(db,"project","id"),
    db => documents.unlinkDocumentTask(db,"project",{documentId:"doc",taskId:"task"}),
  ];
  for (const unlink of calls) {
    let writable = false, exists = true;
    const db = {
      rpc: async () => ({data:writable}),
      from() {
        return {
          delete(){this.deleting=true;return this;}, eq(){return this;}, select(){return this;},
          maybeSingle(){return {data:!this.deleting && exists ? {project_id:"project"} : null};},
        };
      },
    };
    await assert.rejects(unlink(db),/권한/);
    writable = true;
    await assert.rejects(unlink(db),/확인/);
    exists = false;
    await unlink(db);
  }
});

test("Q06 · 요약 메일의 빌드 정보 및 Cron 인증 실패 시 발송 차단", async () => {
  const notices = load("lib/notifications.ts", { "./task-status": load("lib/task-status.ts") });
  assert.equal(notices.notificationHref({projectId:"p",buildId:"b"}),"/builds?build=b&project=p");
  assert.match(notices.describeNotification({kind:"build_ready",buildName:"v1.zip"}),/v1\.zip/);
  const { GET } = load("app/api/cron/notification-digest/route.ts", {
    "@/lib/operations": {recordRun:async () => {}},
    "@/lib/supabase/service": { tryCreateServiceSupabaseClient: () => assert.fail("unexpected DB access") },
    "@/lib/supabase/attachment-cleanup": {}, "@/lib/notifications": notices,
    "next/server": { NextResponse: { json: (body, options) => ({ ...options, ...body }) } },
  }, { process: { env:{CRON_SECRET:"fixture"} }, console: { error() {} } });
  for(const header of [null,"invalid","Bearer fixturX"]) {
    assert.equal((await GET({headers:{ get: () => header }})).status,401);
  }
});
