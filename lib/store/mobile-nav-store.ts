"use client";

import { create } from "zustand";

interface MobileNavState {
  /** 휴대폰에서 레일·패널을 담은 왼쪽 메뉴 서랍이 열려 있는지. */
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  /** 버그 탭 뱃지 — 사이드바가 센 미처리 버그 수(없으면 null)를 받아 쓴다(같은 개수를 두 번 세지 않게). */
  bugBadge: number | null;
  setBugBadge: (count: number | null) => void;
}

/** 상단 바 메뉴 버튼·하단 탭 바의 「메뉴」와 사이드바(서랍)가 같은 상태를 쓴다. */
export const useMobileNavStore = create<MobileNavState>()((set) => ({
  isDrawerOpen: false,
  setDrawerOpen: (open) => set({ isDrawerOpen: open }),
  bugBadge: null,
  setBugBadge: (count) => set({ bugBadge: count }),
}));
