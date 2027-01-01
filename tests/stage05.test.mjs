import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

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

test("Q17 · 빌드별 최신 판정만 집계하고 보류와 미해결 Blocker를 구분", () => {
  const qa = load("build-qa");
  const row = {source_id:"a",source_type:"bug",severity:"Blocker",status:"Open",build_id:"43",
    history:[{build_id:"42",verdict:"recur"},{build_id:"43",verdict:"pass"}]};
  const checklist = [
    row,{...row,history:[]},{...row,source_id:"b",status:"Closed",history:[{build_id:"43",verdict:"hold"}]},
    {...row,source_id:"c",status:"In Progress",history:[{build_id:"43",verdict:"recur"}]},
  ];
  assert.deepEqual(qa.qaCounts(checklist),{total:4,pending:2,pass:1,recur:1,blocker:2});
});

function demoFixture() {
  const records = new Map();
  const localStorage = { getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) };
  const qa = load("build-qa");
  const demo = load("demo-build-qa", { "./build-qa": qa }, { localStorage });
  const task = { id: "task", title: "작업", status: "Todo", assignee: {name:"A"},
    qaChecks: [{label:"점프"}, {label:"점프"}] };
  return { ...demo, task, localStorage, builds: qa.demoBuilds };
}

test("Q17 · 데모에서 같은 체크 문구의 각 판정과 재검증 이력을 분리한다", async () => {
  const { demoSource, task, builds: [current, previous] } = demoFixture();
  const first = demoSource(previous, [task], []);
  const rows = await first.preview([]);
  assert.deepEqual(rows.map(r => [r.check_no, r.label]), [[1,"점프"],[2,"점프"]]);
  await first.confirm([], rows);
  const [a, b] = await first.read(previous.id);
  assert.notEqual(a.id,b.id);
  await first.review(b,"hold","확인");
  await assert.rejects(first.review(b,"pass",""), {code:"40001"});
  assert.deepEqual((await first.read(previous.id)).map(r => r.history.length),[0,1]);
  const second = demoSource(current, [task], []);
  const next = await second.preview([b.id]);
  assert.equal(next.length,2);
  assert.deepEqual(next.map(r => r.previous_item),[null,b.id]);
  assert.deepEqual(next[1].relations,["direct","sprint","retest"]);
  await second.confirm([b.id],next);
  const fresh = await second.read(current.id);
  await second.review(fresh[1],"pass","");
  assert.deepEqual((await second.read(current.id)).map(r => r.history.map(h => h.verdict)),[[],["pass","hold"]]);
  assert.equal((await first.read(previous.id))[1].history.length,1);
});

test("Q17 · 기존 데모 판정은 추가 작업·버그와 분리하고 삭제된 원본만 미연결 처리한다", async () => {
  const { demoSource, demoQaMembers, task, localStorage, builds: [build] } = demoFixture();
  const bug = {id:"bug",title:"오류",severity:"Minor",status:"Open",assignee:{name:"C"}};
  const old = {id:build.id+"-"+task.id,build_id:build.id,source_type:"task",source_id:task.id,
    label:"",check_no:0,title:"작업",relations:["direct"],history:[{build_id:build.id,revision:1,verdict:"pass"}]};
  localStorage.setItem("squaddesk-demo-qa-v1",JSON.stringify([old,
    {...old,id:"old-bug",source_type:"bug",source_id:bug.id,history:[]}]));
  const others = [{...task,id:"task2",assignee:{name:"B"},qaChecks:[]}];
  const bugs = [bug,{...bug,id:"bug2",severity:"Blocker",assignee:{name:"D"}}];
  const tasks = [task,...others];
  const members = demoQaMembers(tasks,bugs);
  const rows = await demoSource(build,tasks,bugs).read(build.id);
  assert.deepEqual(rows.map(r=>members.find(m=>m.id===r.assignee)?.name),["A","C"]);
  assert.equal(rows[0].history[0].verdict,"pass");
  assert.equal(rows[1].severity,"Minor");
  const removed = demoSource(build,others,bugs.slice(1));
  assert.ok((await removed.read(build.id)).every(r=>!r.status && !r.assignee && !r.severity));
  assert.equal((await removed.preview([]))[0].check_no,0);
});

test("Q18 · 조건 변경과 삭제된 담당자·스프린트 확인, 동적 기준은 유지", () => {
  const filters = load("personal-filters");
  const preset = filters.boardPresets[1].criteria;
  assert.equal(filters.invalidCondition(preset,[],[]),"");
  assert.ok(filters.invalidCondition({...preset,owner:"old"},["new"],[]));
  assert.ok(filters.invalidCondition({...preset,sprint:"old"},[],["new"]));
  assert.equal(filters.sameConditions({...preset,owner:"me"}, preset),false);
  assert.equal(filters.sameConditions(Object.fromEntries(Object.entries(preset).reverse()),preset),true);
});

test("Q18 · 동명 결과와 유형별 더 보기, 중복 응답 병합", () => {
  const {mergeSearchPage} = load("workspace-search");
  const rows = Array.from({length:6},(_,id)=>({kind:"build",id:String(id),label:"같은 제목"}));
  const first = mergeSearchPage({},[...rows,{...rows[0],kind:"document"}]);
  assert.equal(first.build.entries.length,5);
  assert.equal(first.build.more,true);
  const next = mergeSearchPage(first,rows.slice(4),"build");
  assert.equal(next.build.entries.length,6);
  assert.equal(next.build.more,false);
  assert.equal(next.document.entries.length,1);
});

const env = {SQUADDESK_OPERATOR_IDS:" staff,guest "};
const ops = load("operations",{"server-only":{}},{process:{env}});
const now = Date.parse("2027-01-01T02:00:00Z");
const last = {id:"11111111-1111-4111-8111-111111111111",ran_at:new Date(now-86400000).toISOString(),issue:null,
  processed:500,sent:0,failed:0,uncertain:0,pending:501,quarantined:0,oldest_at:null};
const data = ops.jobs.map(job=>({job,last:{...last,email:"secret@example.invalid",token:"raw"},success:null,history:[last]}));

test("Q19 · 정상 잔량, 예약 유예 경계, 조용한 웹훅, 수집 장애를 구분", () => {
  const status = (change,time=now-1,job="cleanup") => ops.health({job,last:{...last,...change}},time).state;
  assert.equal(status({}),"정상");
  assert.equal(status({},now),"실패");
  assert.equal(status({},now+864000000,"webhook"),"정상");
  assert.equal(status({uncertain:1}),"주의");
  assert.equal(status({issue:"uncertain"}),"주의");
  assert.equal(status({quarantined:1}),"주의");
  assert.equal(status({failed:1}),"실패");
  assert.equal(status({issue:"collection"}),"미확인");
  assert.equal(ops.health({job:"mail",last:null},now).state,"미확인");
});

test("Q19 · 운영자만 서비스 DB에 접근, 응답 필드 제한과 수집 오류", async () => {
  let user, serviceCalls = 0, unavailable = false;
  const auth = load("supabase/operations",{
    "server-only":{}, "../operations":ops,
    "./server":{tryCreateServerSupabaseClient:async()=>({auth:{getUser:async()=>({data:{user}})}})},
    "./service":{tryCreateServiceSupabaseClient:()=>({rpc:async()=>{serviceCalls++; return {data,error:unavailable};}})},
  });
  const {GET} = load("../app/api/operations/route",{"@/lib/supabase/operations":auth});
  const get = () => GET(new Request("http://localhost/api/operations?days=30"));
  assert.equal(load("operations",{"server-only":{}},{process:{env:{}}}).isOperator({id:"staff",isGuest:false}),false);
  for (const identity of [null,{id:"owner"},{id:"member"},{id:"guest",is_anonymous:true}]) {
    user = identity;
    assert.equal((await auth.operationsData(7)).allowed,false);
    assert.equal((await get()).status,403);
  }
  assert.equal(serviceCalls,0);
  user = {id:"staff"};
  const response = await get();
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/no-store/);
  const payload = await response.text();
  assert.doesNotMatch(payload,/secret|email|raw|token/);
  assert.equal(JSON.parse(payload)[0].last.pending,501);
  assert.equal(ops.safeOverview(data.map(x=>({...x,last:{...last,issue:"raw"}}))),null);
  unavailable = true;
  assert.equal((await get()).status,503);
});

test("Q19 · 운영 화면은 권한 거절 시 이동하고 허용 시 이력과 수집 장애를 표시", async () => {
  const page = readFileSync(new URL("../app/(app)/operations/page.tsx", import.meta.url),"utf8");
  const js = ts.transpileModule(page,{
    compilerOptions:{jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
  }).outputText;
  let response = {allowed:false};
  const deps = {
    "@/lib/operations":ops,
    "@/lib/supabase/operations":{period:()=>7,operationsData:async()=>response},
    "next/navigation":{redirect:dest=>{throw Error(dest);}},
    "next/link":"a",
  };
  const out = {};
  new Function("exports","require",js)(out,id=>deps[id] ?? require(id));
  const render = async()=>renderToStaticMarkup(await out.default({searchParams:Promise.resolve({})}));
  await assert.rejects(render(),/dashboard/);
  response = {allowed:true, data:ops.safeOverview(data)};
  const html = await render();
  assert.match(html,/GitHub 웹훅/);
  assert.match(html,/501/);
  assert.match(html,/이력 및 복구 절차/);
  assert.doesNotMatch(html,/secret|example.invalid|<form|<button/);
  response.data = null;
  const fallback = await render();
  assert.match(fallback,/미확인/);
  assert.doesNotMatch(fallback,/>정상</);
});

test("Q19 · 처리한 알림과 발송 수를 나눠 기록하고 수집 실패가 발송을 재시도하지 않음", async () => {
  const calls = [];
  const client = {rpc:async (...args)=>{calls.push(args);return {error:true};}};
  const quiet = load("operations",{"server-only":{}},{console:{error(){}}});
  await quiet.recordRun(client,"mail",12,0,null,3);
  assert.deepEqual(calls,[["record_service_run",{p_job:"mail",p_processed:12,p_sent:3,p_failed:0,p_issue:null}]]);
});
