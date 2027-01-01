import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

// 컴포넌트는 zinc(중립색)/cyan(포인트색)/상태색 클래스를 쓰지만, 실제 값은 globals.css의 CSS 변수에서 온다.
// 테마(다크/라이트)는 변수만 바꾸면 되도록 팔레트를 토큰으로 매핑한다.
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;

function tokenScale(name: string, shades: readonly number[] = SHADES) {
  return Object.fromEntries(shades.map((shade) => [shade, `rgb(var(--${name}-${shade}) / <alpha-value>)`]));
}

// 상태색은 글자로 쓰는 300·400 단계와 옅은 배경으로 쓰는 500 단계만 토큰으로 바꾼다 —
// 라이트 모드에서 흰 바탕에 읽히도록 글자 단계만 진해진다(globals.css). 나머지 단계는 Tailwind 기본값.
const HUE_SHADES = [300, 400, 500] as const;
const HUES = ["red", "amber", "emerald", "blue", "rose", "violet", "orange", "purple", "pink"] as const;

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      transitionDuration: { DEFAULT: "220ms" },
      transitionTimingFunction: { DEFAULT: "var(--ease-ui)" },
      colors: {
        zinc: tokenScale("neutral"),
        cyan: tokenScale("accent"),
        ...Object.fromEntries(HUES.map((hue) => [hue, tokenScale(hue, HUE_SHADES)])),
        // 소프트 글래스 표면(globals.css) — 반투명 패널·떠오른 항목·패널 가장자리.
        surface: {
          panel: "var(--surface-panel)",
          sidebar: "var(--surface-sidebar)",
          raised: "var(--surface-raised)",
          popover: "var(--surface-popover)",
          // 패널 안 구분선 — 글자색(neutral-100)을 7%만 깔아 다크·라이트 모두 같은 농도로 보인다.
          hairline: "rgb(var(--neutral-100) / 0.07)",
          // 패널 안 항목 hover 바탕 — 같은 원리로 5%.
          hover: "rgb(var(--neutral-100) / 0.05)",
        },
        // 왼쪽 아이콘 레일 — 테마와 상관없이 어두운 기둥이라 neutral 토큰 대신 전용 색을 쓴다.
        rail: {
          DEFAULT: "var(--rail-bg)",
          active: "var(--rail-active)",
          icon: "var(--rail-icon)",
          fg: "var(--rail-fg)",
        },
      },
      boxShadow: {
        panel: "var(--panel-shadow)",
        raised: "var(--raised-shadow)",
        rail: "var(--rail-shadow)",
      },
      // 소프트 글래스 곡률 — 버튼·카드 16px, 큰 카드 18px, 패널 24~28px.
      borderRadius: {
        DEFAULT: "0.375rem",
        md: "0.625rem",
        lg: "0.75rem",
        xl: "1rem",
        "2xl": "1.125rem",
        "3xl": "1.75rem",
      },
    },
  },
  plugins: [
    // 터치 기기(호버 없음)·마우스 기기 전용 — 호버로만 드러나는 조작을 터치에서는 늘 보이게 할 때 쓴다(touch:opacity-100).
    plugin(({ addVariant }) => {
      addVariant("touch", "@media (hover: none)");
      addVariant("mouse", "@media (hover: hover)");
    }),
  ],
};

export default config;
