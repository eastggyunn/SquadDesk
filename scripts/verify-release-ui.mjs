// 격리된 데모를 먼저 실행한다. 실제 서비스의 계정·편집 데이터는 사용하지 않는다.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const port = Number(process.env.DEMO_PORT ?? 3100);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const baseURL = "http://127.0.0.1:" + port;
const routes = ["/","/dashboard","/kanban","/bugs","/schedule","/chat","/domains","/docs",
  "/builds","/members","/settings","/profile","/login","/signup","/invite/stage06-local",
  "/forgot-password","/reset-password","/recovery"];
const widths = [320,375,390,768,820,1024,1279,1280,1440];
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  ignoreDefaultArgs: ["--hide-scrollbars"],
});
console.log("Chrome",browser.version(),process.platform,process.arch);
const problems = [];
const check = (ok, detail) => { if (!ok) problems.push(detail); };
const totals = {routes:0, views:0, panels:0, drawers:0, keyboards:0, motion:0, zoom:0};
const button = (page, name) => page.getByRole("button",{name, exact:true});
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  for (let i=0;i<3;i++) await new Promise(requestAnimationFrame);
});
async function openPage(options = {}) {
  const page = await browser.newPage({baseURL,locale:"ko-KR",timezoneId:"Asia/Seoul",hasTouch:true,
    viewport:{width:1440,height:900},reducedMotion:"reduce",...options});
  page.setDefaultTimeout(6500);
  page.setDefaultNavigationTimeout(50000);
  page.on("pageerror",e=>problems.push([new URL(page.url()).pathname,e.name]));
  page.on("response",res=>{if(res.status()>=500)problems.push([new URL(res.url()).pathname,res.status()]);});
  return page;
}
async function visit(page, path) {
  const response = await page.goto(path);
  assert.equal(response?.status(),200,path);
  await page.waitForFunction(()=>document.body.innerText.trim().length>3);
  await settle(page);
  assert.ok(!(await page.locator("nextjs-portal [data-nextjs-dialog]").count()),path);
}
async function inspect(page, label) {
  const stats = await page.evaluate(()=>{
    const root = document.documentElement, main = document.querySelector("#app-main");
    const first = [...document.querySelectorAll("[data-task-title]")].find(el => el.getBoundingClientRect().width);
    const rect = first?.getBoundingClientRect();
    return {
      documentOverflow:root.scrollWidth-root.clientWidth,
      mainOverflow:main ? main.scrollWidth-main.clientWidth : 0,
      titleWidth:rect?.width, titleBottom:rect?.bottom,
      tabTop:document.querySelector("[data-mobile-tabs]")?.getBoundingClientRect().top,
      visibleText:document.body.innerText.trim().length,
    };
  });
  check(stats.documentOverflow <= 1 && stats.mainOverflow <= 1 && stats.visibleText > 3, [label,stats]);
  if (label.startsWith("/kanban:320:") && !label.endsWith("drawer")) {
    check(stats.titleWidth > 0 && stats.titleBottom <= stats.tabTop,[label,"card",stats]);
  }
  totals.views++;
}
async function matrix() {
  const page = await openPage();
  await visit(page,"/builds");
  await page.getByText("데모 · 이 브라우저",{exact:false}).waitFor();
  for (const path of routes) {
    await page.setViewportSize({width:1440,height:900});
    await visit(page,path);
    if (path === "/kanban") await page.locator("[data-task-title]").first().waitFor();
    const panel = page.locator("button[aria-controls=context-panel]");
    const hasPanel = await panel.count() > 0;
    totals.routes++;
    for (const width of widths) {
      await page.setViewportSize({width,height:width===320?640:width<768?844:900});
      await settle(page);
      for (const colorScheme of ["light","dark"]) {
        await page.emulateMedia({colorScheme,reducedMotion:"reduce"});
        await settle(page);
        const label = [path,width,colorScheme].join(":");
        await inspect(page,label);
        if (width >= 768 && hasPanel) {
          const before = await panel.getAttribute("aria-expanded");
          await panel.click();
          await settle(page);
          check((await panel.getAttribute("aria-expanded")) !== before, [label,"toggle"]);
          await inspect(page,label+":toggled");
          totals.panels++;
        }
        if (width < 768 && (hasPanel || path === "/dashboard")) {
          await button(page,"메뉴 열기").tap();
          await page.locator("[data-nav-drawer][data-open]").waitFor();
          await settle(page);
          await inspect(page,label+":drawer");
          if(path === "/dashboard") {
            await button(page,"설정").tap();
            const popover = page.locator("[data-popover]").last();
            await popover.waitFor();
            await settle(page);
            const fits = await popover.evaluate(el=>{
              const r=el.getBoundingClientRect();
              return r.x>=-1 && r.y>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1;
            });
            check(fits,[label,"settings"]);
            await page.keyboard.press("Escape");
            await popover.waitFor({state:"hidden"});
          }
          await page.keyboard.press("Escape");
          await page.locator("[data-nav-drawer][data-open]").waitFor({state:"detached"});
          totals.drawers++;
        }
      }
    }
    console.log("Layout",path,hasPanel?"panel":"page",problems.length);
  }
  await page.close();
}
async function keyboardAndMotion() {
  for (const osReduce of [true,false]) for (const preference of ["off","on"]) {
    const page=await openPage({reducedMotion:osReduce?"reduce":"no-preference"});
    await page.addInitScript(value => localStorage.setItem("squaddesk-motion",value),preference);
    await visit(page,"/kanban");
    const title=page.locator("[data-task-title]").first();
    await title.waitFor();
    const motion = await page.evaluate(()=>document.documentElement.dataset.motion);
    assert.equal(motion,osReduce || preference==="off"?"off":"on");
    totals.motion++;
    await title.focus();
    await page.keyboard.press("Enter");
    const dialog=page.getByRole("dialog").last();
    await dialog.waitFor();
    await settle(page);
    for(const key of ["Tab","Tab","Shift+Tab"]) {
      await page.keyboard.press(key);
      check(await dialog.evaluate(el=>el.contains(document.activeElement)),["focus",motion,key]);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    await settle(page);
    check(await title.evaluate(el=>el===document.activeElement),["return focus",osReduce,preference]);
    totals.keyboards++;
    await page.close();
  }
}
async function narrowViews() {
  for(const [width,height,scale] of [[720,450,2],[844,390,1]]) {
    // 1440×900에서 200% 확대 시와 같은 CSS 뷰포트. 실제 브라우저 배율·실기기와 구분한다.
    const page=await openPage({viewport:{width,height},deviceScaleFactor:scale});
    for(const path of ["/dashboard","/kanban","/bugs","/schedule","/chat","/docs","/builds","/recovery"]) {
      await visit(page,path);
      await inspect(page,path+":"+width+":scale"+scale);
      totals.zoom++;
    }
    await page.close();
  }
}
try {
  await matrix();
  await keyboardAndMotion();
  await narrowViews();
} finally {
  await browser.close();
  console.log(JSON.stringify({totals,failures:problems.length,examples:problems.slice(0,12)}));
}
assert.equal(problems.length,0,"release UI checks");
