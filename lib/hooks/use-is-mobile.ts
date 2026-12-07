"use client";

import { useSyncExternalStore } from "react";

/** 휴대폰 화면 기준 — Tailwind의 md(768px) 아래. CSS 쪽(max-md:, globals.css의 @media)과 같은 경계를 쓴다. */
const MOBILE_QUERY = "(max-width: 767px)";

// 렌더마다 부르는 getSnapshot이 매번 새 MediaQueryList를 만들지 않게 하나를 만들어 둔다(브라우저에서 처음 쓸 때).
let mediaQuery: MediaQueryList | null = null;
const getMediaQuery = () => (mediaQuery ??= window.matchMedia(MOBILE_QUERY));

function subscribe(listener: () => void) {
  getMediaQuery().addEventListener("change", listener);
  return () => getMediaQuery().removeEventListener("change", listener);
}

/** 지금 휴대폰 폭인지. 서버 렌더와 hydration에서는 false — 처음 보이는 모양은 CSS(max-md:)가 맡고, 이 값은 동작만 바꾼다. */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, () => getMediaQuery().matches, () => false);
}
