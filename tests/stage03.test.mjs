import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const api = {};
new Function("exports", ts.transpileModule(read("lib/floating-position.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText)(api);
const { placeFloating } = api;

test("Q09 · 서랍 위쪽 설정 메뉴는 아래로, 하단 달력은 위로 열린다", () => {
  const bounds = { left: 8, right: 312, top: 8, bottom: 632 };
  const size = { width: 340, height: 400 };
  const menu = placeFloating({ left: 248, right: 292, top: 12, bottom: 56 }, size, bounds, "right", "end");
  assert.deepEqual([menu.left, menu.top, menu.maxWidth, menu.transformOrigin], [8, 64, 304, "right top"]);
  const calendar = placeFloating({ left: 200, right: 300, top: 560, bottom: 600 }, size, bounds, "right", "start");
  assert.deepEqual([calendar.up, calendar.top], [true, 152]);
});

test("Q09 · 키보드와 안전 영역이 바뀌어도 메뉴 네 모서리는 보이는 범위 안에 남는다", () => {
  for (const width of [320, 375, 390, 768, 820, 1024, 1279, 1280, 1440]) {
    for (const height of [232, 390, 640, 844]) {
      const bounds = { left: 23, right: width - 21, top: 50, bottom: height - 12 };
      for (const placement of ["top", "bottom", "right"]) for (const align of ["start", "end"]) {
        for (const left of [12, width / 2, width - 44]) for (const top of [14, height / 2, height - 44]) {
          const anchor = { left, right: left + 40, top, bottom: top + 40 };
          const size = { width: 320, height: 480 };
          const pos = placeFloating(anchor, size, bounds, placement, align);
          assert.ok(pos.left >= bounds.left && pos.top >= bounds.top && pos.maxHeight > 0);
          assert.ok(pos.left + Math.min(size.width, pos.maxWidth) <= bounds.right);
          assert.ok(pos.top + Math.min(size.height, pos.maxHeight) <= bounds.bottom);
        }
      }
    }
  }
});

function contrast(a, b) {
  const luminance = channels => channels.reduce((sum, value, i) => {
    const v = value / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
  const pair = [a, b].map(luminance).sort((a, b) => a - b);
  return (pair[1] + 0.05) / (pair[0] + 0.05);
}

test("Q10 · 두 테마의 탭, 콘솔, 버튼과 스위치 대비", () => {
  const css = read("app/globals.css");
  for (const selector of [":root", ':root[data-theme="light"]']) {
    const theme = css.split(selector + " {")[1].split("}")[0];
    const color = key => theme.split("--" + key + ": ")[1].split(";")[0].split(" ").map(Number);
    for (const [text, surface] of [
      ["neutral-50", "neutral-700"], ["emerald-400", "neutral-900"],
      ["neutral-950", "accent-500"], ["neutral-950", "accent-400"],
      ["neutral-500", "neutral-900"]
    ]) assert.ok(contrast(color(text), color(surface)) >= 4.5, selector + " " + text);
    assert.ok(contrast([113, 118, 128], color("neutral-900")) >= 3);
  }
  for (const danger of [[185, 28, 28], [153, 27, 27]]) assert.ok(contrast([255, 255, 255], danger) >= 4.5);
});
