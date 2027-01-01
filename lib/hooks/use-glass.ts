"use client";

import { useSyncExternalStore } from "react";
import { GLASS_STORAGE_KEY, LIVE_BACKDROP_STORAGE_KEY, MOTION_STORAGE_KEY } from "@/lib/theme";

type FlagName = "glass" | "live";

// 같은 설정을 여러 컴포넌트가 읽는다(설정 팝업·레일·패널 등) — 바꾸면 모두 같은 렌더에서 따라오게 구독을 둔다.
const listeners = new Set<() => void>();
const reducedMotion = "(prefers-reduced-motion: reduce)";

function updateMotion() {
  const root = document.documentElement;
  const userEnabled = root.dataset.motionPreference !== "off";
  root.dataset.motion = userEnabled && !window.matchMedia(reducedMotion).matches ? "on" : "off";
  listeners.forEach((listener) => listener());
}

export function observeSystemMotion() {
  const query = window.matchMedia(reducedMotion);
  updateMotion();
  query.addEventListener("change", updateMotion);
  return () => query.removeEventListener("change", updateMotion);
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * html[data-{name}="off"]로 켜고 끄는 화면 설정(기본은 켬). 선택은 이 브라우저에 저장되어 새로고침 후에도 유지되고,
 * 첫 화면은 THEME_BOOT_SCRIPT가 미리 적용해 둔다. 서버 렌더에서는 켬으로 본다.
 */
function useHtmlFlag(name: FlagName, storageKey: string) {
  const isEnabled = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset[name] !== "off",
    () => true
  );

  function change(next: boolean) {
    const root = document.documentElement;
    if (next) delete root.dataset[name];
    else root.dataset[name] = "off";
    try {
      if (next) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, "off");
    } catch {
      // 저장이 막힌 환경(시크릿 창 등)에서도 이번 화면에는 적용된다.
    }
    listeners.forEach((listener) => listener());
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

/** 장식용 움직임 켬/끔 — 끄면(=애니메이션 줄이기) 메뉴 배경 미끄러짐·아이콘 기울기·패널 줄 시차·화면 등장이 빠진다. */
export function useFullMotion() {
  const isEnabled = useSyncExternalStore(subscribe, () => document.documentElement.dataset.motion !== "off", () => true);
  const userEnabled = useSyncExternalStore(subscribe, () => document.documentElement.dataset.motionPreference !== "off", () => true);

  function change(next: boolean) {
    document.documentElement.dataset.motionPreference = next ? "on" : "off";
    try {
      if (next) localStorage.removeItem(MOTION_STORAGE_KEY);
      else localStorage.setItem(MOTION_STORAGE_KEY, "off");
    } catch {
      // The preference still applies to this page.
    }
    updateMotion();
  }

  const systemReduced = useSyncExternalStore(subscribe, () => window.matchMedia(reducedMotion).matches, () => false);
  return { isEnabled, userEnabled, systemReduced, change };
}
