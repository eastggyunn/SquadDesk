"use client";

import { useEffect, useState } from "react";
import { skyColors } from "@/lib/sky";

/** 색을 다시 맞추는 간격 — 1분마다 아주 조금씩 바뀌므로 바뀌는 순간이 눈에 띄지 않는다. */
const UPDATE_MS = 60_000;

function isLightTheme() {
  const theme = document.documentElement.dataset.theme;
  if (theme) return theme === "light";
  return window.matchMedia("(prefers-color-scheme: light)").matches;
}

function currentHour() {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

/** 번짐마다 한 바퀴 도는 데 걸리는 시간(분)과 움직이는 폭(%). 서로 달라 같은 모양이 되풀이되지 않는다. */
const DRIFTS = [
  { periodMin: 70, x: 5, y: 4, scale: 0.06 },
  { periodMin: 85, x: -6, y: 5, scale: 0.04 },
  { periodMin: 100, x: 4, y: -5, scale: 0.08 },
] as const;

/** 시각에 따라 정해지는 번짐 위치 — 1분마다 조금씩 옮겨(CSS가 2초에 걸쳐 넘김) 떠다니는 느낌만 남긴다. */
function driftTransforms(hour: number) {
  const minutes = hour * 60;
  return DRIFTS.map(({ periodMin, x, y, scale }) => {
    const t = (Math.sin((minutes / periodMin) * Math.PI * 2) + 1) / 2;
    return `translate(${(x * t).toFixed(2)}%, ${(y * t).toFixed(2)}%) scale(${(1 + scale * t).toFixed(3)})`;
  });
}

/**
 * 시간대 라이브 배경 — 낮에는 밝은 하늘색, 노을엔 살구빛, 밤으로 갈수록 점점 어두워진다(lib/sky.ts).
 * 1분마다 색과 번짐 위치를 다시 계산해 2초에 걸쳐 넘기고, 그 사이엔 아무것도 움직이지 않는다
 * (계속 움직이면 유리 패널의 흐림을 매 프레임 다시 그려야 한다). 글래스 끔·라이브 배경 끔이면 CSS가 숨긴다.
 */
export function LiveBackdrop() {
  const [sky, setSky] = useState<{ colors: Record<string, string>; drifts: string[] } | null>(null);

  useEffect(() => {
    const update = () => {
      const hour = currentHour();
      setSky({ colors: skyColors(hour, isLightTheme()), drifts: driftTransforms(hour) });
    };
    update();
    const timer = window.setInterval(update, UPDATE_MS);
    // 테마를 바꾸면 바로 그 테마의 하늘로 바꾼다.
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: light)");
    media.addEventListener("change", update);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, []);

  // 서버 시각과 브라우저 시각이 달라 첫 색이 튀지 않도록, 마운트 뒤에 계산한 색으로 서서히 나타난다.
  if (!sky) return null;
  return (
    <div aria-hidden="true" className="live-backdrop" style={sky.colors as React.CSSProperties}>
      {(["a", "b", "c"] as const).map((name, index) => (
        <span key={name} className={`live-backdrop-blob live-backdrop-${name}`} style={{ transform: sky.drifts[index] }} />
      ))}
    </div>
  );
}
