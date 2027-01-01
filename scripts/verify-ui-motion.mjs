// 실행 중인 로컬 데모에서 node scripts/verify-ui-motion.mjs 로 확인한다.
// Playwright의 기본 숨김 스크롤바로 검사하면 Windows의 본문 폭 변화를 놓친다.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const port = Number(process.env.DEMO_PORT ?? 3100);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  ignoreDefaultArgs: ["--hide-scrollbars"],
});

try {
  const page = await browser.newPage({
    baseURL: "http://127.0.0.1:" + port,
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  // 시작점과 도착점 사이도 샘플링한다. 퇴장한 카드는 최종 위치 비교에서 제외한다.
  async function checkSelection(label) {
    const { positions, target, cards } = await button(label).evaluate(async trigger => {
      const pill = trigger.parentElement.querySelector("[data-segment-indicator]");
      const items = [...document.querySelectorAll("[data-task-card]")];
      const positions = [];
      const cards = items.map(() => []);
      const start = performance.now();
      function sample() {
        positions.push(pill.getBoundingClientRect().x);
        items.forEach((item, i) => cards[i].push(item.getBoundingClientRect().y));
      }
      sample();
      trigger.click();
      do {
        await new Promise(requestAnimationFrame);
        sample();
      } while (performance.now() - start < 550);
      return {
        positions,
        target: trigger.getBoundingClientRect().x,
        cards: cards.filter((_, i) => items[i].isConnected),
      };
    });
    assert.ok(Math.abs(positions.at(-1) - target) < 1, label + " 배경 도착 위치");
    assert.ok(positions.some(x => Math.abs(x - target) > 2 && Math.abs(x - positions[0]) > 2),
      label + " 중간 위치 없음");
    for (const path of cards) {
      const direction = Math.sign(path.at(-1) - path[0]);
      for (let i = 1; i < path.length; i++) {
        const step = path[i] - path[i - 1];
        assert.ok(direction ? direction * step >= -1 : Math.abs(step) <= 1, label + " 카드 역방향 이동");
      }
    }
  }

  await page.goto("/domains");
  await page.getByText("SquadDesk 데모", { exact: true }).first().waitFor();
  const task = page.locator("main button.grid").first();
  await task.waitFor();
  const geometry = () => page.locator("main").evaluate(el => [el.offsetWidth, scrollY]);
  const initial = await geometry();
  await button("업무 영역 추가").click();
  await dialog.waitFor();
  assert.ok((await dialog.boundingBox()).width <= 320);
  assert.deepEqual(await geometry(), initial);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await task.scrollIntoViewIfNeeded();
  const before = await geometry();
  const positions = await task.evaluate(async trigger => {
    const path = [];
    const start = performance.now();
    trigger.click();
    do {
      await new Promise(requestAnimationFrame);
      const drawer = document.querySelector(".motion-drawer");
      if (drawer) path.push(drawer.getBoundingClientRect().x);
    } while (performance.now() - start < 750);
    return path;
  });
  assert.ok(positions[0] - positions.at(-1) > 15, "작업 편집창 진입 누락");
  for (let i = 1; i < positions.length; i++) {
    const distance = positions[i - 1] - positions[i];
    assert.ok(distance >= -0.5 && distance < 7, "작업 편집창이 한 프레임에 " + distance + "px 이동");
  }
  await page.getByRole("dialog", { name: "작업 수정" }).waitFor();
  assert.deepEqual(await geometry(), before);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await geometry(), before);

  await page.goto("/dashboard");
  await checkSelection("내 업무");
  await checkSelection("팀 현황");
  await page.goto("/kanban");
  await page.getByRole("button", { name: /^전체 작업/ }).click();
  await page.locator("[data-task-card]").first().waitFor();
  for (const label of ["Medium", "전체보기", "Low", "High", "전체보기"]) await checkSelection(label);

  await page.goto("/bugs");
  const search = page.getByRole("textbox", { name: "제목, 발생 위치로 검색" });
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await search.waitFor();
    const settled = () => search.evaluate(async el => {
      const shell = el.parentElement;
      await new Promise(requestAnimationFrame);
      await Promise.allSettled(shell.getAnimations().map(animation => animation.finished));
      const { right, width } = shell.getBoundingClientRect();
      return { right, width };
    });
    const collapsed = await settled();
    await search.click();
    const expanded = await settled();
    assert.ok(expanded.width > collapsed.width && Math.abs(expanded.right - collapsed.right) < 1);
    await search.press("Escape");
    assert.deepEqual(await settled(), collapsed);
  }
  assert.deepEqual(errors, []);
  console.log("업무 영역·대시보드·칸반·버그 검색 동작 검증 통과");
} finally {
  await browser.close();
}
