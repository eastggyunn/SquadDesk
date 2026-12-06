"use client";

import { useEffect, useState } from "react";
import { GLASS_STORAGE_KEY, LIVE_BACKDROP_STORAGE_KEY } from "@/lib/theme";

/**
 * html[data-{name}="off"]로 켜고 끄는 화면 설정(기본은 켬). 선택은 이 브라우저에 저장되어 새로고침 후에도 유지되고,
 * 첫 화면은 THEME_BOOT_SCRIPT가 미리 적용해 둔다.
 */
function useHtmlFlag(name: "glass" | "live", storageKey: string) {
  // 서버 렌더에는 저장소가 없으므로 켬으로 시작하고, 마운트 직후 화면에 적용된 값으로 맞춘다.
  const [isEnabled, setIsEnabled] = useState(true);

  useEffect(() => {
    setIsEnabled(document.documentElement.dataset[name] !== "off");
  }, [name]);

  function change(next: boolean) {
    setIsEnabled(next);
    const root = document.documentElement;
    if (next) delete root.dataset[name];
    else root.dataset[name] = "off";
    try {
      if (next) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, "off");
    } catch {
      // 저장이 막힌 환경(시크릿 창 등)에서도 이번 화면에는 적용된다.
    }
  }

  return { isEnabled, change };
}

/** 글래스 효과 켬/끔. */
export function useGlass() {
  return useHtmlFlag("glass", GLASS_STORAGE_KEY);
}

/** 시간대 라이브 배경 켬/끔. */
export function useLiveBackdropSetting() {
  return useHtmlFlag("live", LIVE_BACKDROP_STORAGE_KEY);
}
