// 준비된 두 로컬 프로덕션 빌드에서만 실행한다. 인수는 별도로 빌드한 이전 앱 폴더이다.
// 실제 배포·DB 마이그레이션·예약 작업·외부 요청 없이 같은 주소의 앱을 C → B → C로 교체한다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

assert.ok(process.argv[2],"Pass the isolated previous build directory");
const candidate = realpathSync(fileURLToPath(new URL("..",import.meta.url)));
const baseline = realpathSync(process.argv[2]);
assert.notEqual(candidate,baseline);
function inspect(folder) {
  for (const file of [".env",".env.local",".env.production",".env.production.local"]) {
    assert.ok(!existsSync(join(folder,file)), "Use a clean copy without environment files");
  }
  const packageJson = JSON.parse(readFileSync(join(folder,"package.json"),"utf8"));
  assert.equal(packageJson.name,"squad-desk");
  return readFileSync(join(folder,".next","BUILD_ID"),"utf8").trim();
}
const current = inspect(candidate), previous = inspect(baseline);
assert.notEqual(current,previous);
const host="127.0.0.1";
const socket=createServer();
socket.listen(0,host);
await once(socket,"listening");
const port=socket.address().port;
await new Promise(resolve=>socket.close(resolve));
const origin="http://"+host+":"+port;
const environment = Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(path|systemroot|windir|temp|tmp|home|userprofile|localappdata|pathext|comspec|lang)$/i.test(key)));
Object.assign(environment,{
  NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY:"sb_publishable_ci_placeholder",
  NEXT_PUBLIC_SITE_URL:origin, NODE_ENV:"production", NEXT_TELEMETRY_DISABLED:"1",
});
async function probe(path) {
  return fetch(origin+path,{redirect:"manual",signal:AbortSignal.timeout(8000)});
}
async function start(folder, phase, started) {
  const app=spawn(process.execPath,[join(folder,"node_modules","next","dist","bin","next"),"start","-H",host,"-p",String(port)],{
    cwd:folder,env:environment,stdio:["ignore","ignore","inherit"],windowsHide:true,
  });
  const exit = once(app,"exit");
  const stop = async () => {
    if(app.exitCode===null && app.signalCode===null) app.kill();
    await exit;
  };
  try {
    let login;
    for(let attempt=0;attempt<80;attempt++) {
      assert.equal(app.exitCode,null,"local app stopped");
      try { login=await probe("/login");break; } catch { await sleep(100); }
    }
    assert.equal(login?.status,200);
    assert.match(await login.text(),/로그인/);
    const readyMs=Math.round(performance.now()-started);
    const signup = await probe("/signup");
    assert.equal(signup.status,200);
    assert.match(await signup.text(),/회원가입/);
    const protectedPage = await probe("/kanban");
    assert.ok([302,303,307,308].includes(protectedPage.status));
    assert.equal(new URL(protectedPage.headers.get("location"),origin).pathname,"/login");
    if(folder===candidate) {
      const access=await probe("/api/operations");
      assert.equal(access.status,403);
      assert.equal(await access.text(),"");
      assert.equal((await probe("/forgot-password")).status,200);
    }
    console.log("R01 app",JSON.stringify({phase,build:folder===candidate?current:previous,readyMs,
      checkedMs:Math.round(performance.now()-started),signedOutRedirect:protectedPage.status}));
    return stop;
  } catch (error) { await stop(); throw error; }
}
let stop;
try {
  for(const [folder,phase] of [[candidate,"candidate"],[baseline,"rollback"],[candidate,"reapply"]]) {
    const started=performance.now();
    if(stop) { await stop(); stop=undefined; }
    stop=await start(folder,phase,started);
  }
} finally { if(stop) await stop(); }
