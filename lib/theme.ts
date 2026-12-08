// 테마 선택 — "system"이면 OS 설정을 따르고(html에 data-theme 없음), 아니면 html[data-theme]로 고정한다.
// 실제 색은 globals.css의 토큰이 data-theme / prefers-color-scheme에 따라 바꾼다.

export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "squaddesk-theme";

let themeTimer: number | undefined;

export function applyTheme(preference: ThemePreference) {
  const root = document.documentElement;
  window.clearTimeout(themeTimer);
  root.classList.add("is-theme-switching");
  themeTimer = window.setTimeout(() => root.classList.remove("is-theme-switching"), 220);
  if (preference === "system") delete root.dataset.theme;
  else root.dataset.theme = preference;
}

// 글래스 효과 — 기본은 켬. 끄면 html[data-glass="off"]가 붙어 패널이 불투명해지고 흐림 효과가 빠진다(globals.css).
export const GLASS_STORAGE_KEY = "squaddesk-glass";

// 시간대 라이브 배경 — 기본은 켬. 끄면 html[data-live="off"]가 붙어 고정된 바탕으로 돌아간다(LiveBackdrop).
export const LIVE_BACKDROP_STORAGE_KEY = "squaddesk-live-backdrop";
export const MOTION_STORAGE_KEY = "squaddesk-motion";

/**
 * 첫 화면을 그리기 전에 <head>에서 실행하는 스크립트. 저장된 테마·글래스 선택을 미리 적용해,
 * 새로고침할 때 다른 모습이 잠깐 번쩍이지 않게 한다.
 */
export const THEME_BOOT_SCRIPT = `(function () {
  var data = document.documentElement.dataset;
  var motionOff = false;
  try {
    var theme = localStorage.getItem("${THEME_STORAGE_KEY}");
    if (theme === "light" || theme === "dark") data.theme = theme;
    if (localStorage.getItem("${GLASS_STORAGE_KEY}") === "off") data.glass = "off";
    if (localStorage.getItem("${LIVE_BACKDROP_STORAGE_KEY}") === "off") data.live = "off";
    motionOff = localStorage.getItem("${MOTION_STORAGE_KEY}") === "off";
  } catch {}
  data.motionPreference = motionOff ? "off" : "on";
  data.motion = motionOff || matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : "on";
  var hour = new Date().getHours();
  data.ambientTime = hour < 6 || hour >= 20 ? "night" : hour < 10 ? "morning" : hour < 17 ? "day" : "evening";
  if (/Mac/.test(navigator.platform)) data.platform = "mac";
})();`;
