// DEMO_PORT의 로컬 데모만 대상으로 한다. 새 브라우저 컨텍스트의 예시 데이터만 사용한다.
import assert from "node:assert/strict";
import {chromium} from "playwright";

const port = Number(process.env.DEMO_PORT ?? 3100);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined});
const page = await browser.newPage({baseURL:"http://127.0.0.1:" + port, viewport:{width:1440,height:900},locale:"ko-KR"});
const button = name => page.getByRole("button",{name,exact:true});
const text = value => page.getByText(value,{exact:true});
const errors = [];
page.on("pageerror",e=>errors.push(e.message));
page.on("console",m=>{if (m.type()==="error" && !m.text().includes("Failed to load resource")) errors.push(page.url() + " " + m.text().slice(0,200));});
page.setDefaultTimeout(11000);
page.setDefaultNavigationTimeout(45000);
const fit = async () => assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),"horizontal overflow");
try {
  await page.goto("/builds");
  await page.getByText("데모 · 이 브라우저", {exact:false}).waitFor();
  await page.getByLabel("이전 빌드 선택").first().click();
  await page.getByRole("option",{name:/#42/}).click();
  await page.getByRole("checkbox",{name:/재발/}).check();
  await page.getByRole("button",{name:/검증 목록 확정/}).click();
  await page.getByRole("article").filter({hasText:"재검증"}).getByRole("button",{name:"판정",exact:true}).click();
  await button("재발").click();
  assert.ok(await button("판정 저장").isDisabled());
  await button("통과").click();
  await button("판정 저장").click();
  await page.getByText("판정 이력 2건",{exact:false}).click();
  await page.getByText("#42 · 재발",{exact:false}).waitFor();
  if (process.env.CAPTURE_STAGE05) await page.screenshot({path:".next-demo/qa-desktop.png"});
  await page.reload();
  await page.getByText("판정 이력 2건",{exact:false}).waitFor();
  console.log("QA carry, validation, pass, previous verdict and reload OK");
  await page.keyboard.press("Control+k");
  const search = page.locator('[role="combobox"][aria-controls="command-search-results"]');
  await search.fill("release/qa");
  await search.fill("게임 기획서");
  await page.getByRole("option",{name:/게임 기획서/}).waitFor();
  await search.dispatchEvent("keydown",{key:"Enter",isComposing:true,bubbles:true});
  assert.ok(await search.isVisible());
  assert.equal(await page.getByRole("option",{name:/#42/}).count(),0);
  await search.press("Enter");
  await page.waitForURL("**/docs?doc=doc-gdd");
  await button("검색").click();
  await search.fill("release/qa");
  await page.getByRole("option",{name:/#42/}).click();
  await page.waitForURL("**/builds?build=demo-42");
  await page.getByText("#42 QA").waitFor();
  console.log("Document and build search deep links OK");
  for (const path of ["/kanban","/bugs"]) {
    await page.goto(path);
    await button("내 필터").click();
    if (process.env.CAPTURE_STAGE05) {
      await button("내 담당 미해결").waitFor();
      await page.waitForTimeout(400);
      await page.screenshot({path:".next-demo/" + path.slice(1) + "-filters.png"});
    }
    await button("내 담당 미해결").click();
    await button("현재 조건 저장").click();
    await page.getByLabel("필터 이름").fill("한글 필터");
    await button("저장").click();
    await button("한글 필터 수정").click();
    await page.getByLabel("필터 이름").fill("내 조건");
    await button("저장").click();
    await button("내 조건 삭제").waitFor();
    await page.reload();
    await button("내 필터").click();
    await button("내 조건").click();
    await text("내 조건 · 적용 중").waitFor();
    await page.setViewportSize({width:390,height:844});
    await button("내 필터").click();
    await button("내 조건 삭제").click();
    await button("삭제").click();
    await text("저장한 조건이 여기에 표시됩니다.").waitFor();
    await fit();
    await page.keyboard.press("Escape");
    await page.setViewportSize({width:1440,height:900});
    console.log(path,"personal filter CRUD desktop + mobile OK");
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto("/builds");
  await page.getByText("판정 이력 2건",{exact:false}).waitFor();
  await fit();
  if (process.env.CAPTURE_STAGE05) await page.screenshot({path:".next-demo/qa-mobile.png",fullPage:true});
  assert.equal((await page.request.get("/api/operations")).status(),403);
  await page.goto("/operations");
  await page.waitForURL("**/dashboard");
  assert.equal(await page.getByText("서비스 운영 상태",{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log("Mobile QA and non-operator access checks OK");
} catch (error) {
  console.error(page.url(), (await page.locator("body").innerText()).slice(-600), errors.slice(0,3));
  throw error;
} finally { await browser.close(); }
