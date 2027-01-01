"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { revealFrom } from "@/lib/motion";
import { observePosition, placeFloating, viewportBounds } from "@/lib/floating-position";
// Select(드롭다운)와 Combobox(입력 + 추천 목록)가 같은 모양·동작의 떠 있는 목록을 쓰도록 모은 부분.

const GAP = 6;
const MAX_LIST_HEIGHT = 280;
const ESTIMATED_ITEM_HEIGHT = 40;

export const FLOATING_LIST_CLASSNAME =
  "z-[90] overflow-y-auto rounded-xl border border-zinc-700 bg-surface-popover p-1 shadow-panel";

/** hasIndicator: 줄 배경을 따로 미끄러지는 하이라이트(layoutId)로 그릴 때는 줄 자체 배경을 빼 둔다. */
export function floatingOptionClassName(isActive: boolean, isDisabled = false, hasIndicator = false) {
  const activeClass = hasIndicator ? "text-zinc-50" : "bg-zinc-800 text-zinc-50";
  return `relative flex cursor-pointer items-center justify-between gap-3 break-words [overflow-wrap:anywhere] rounded-lg px-2.5 py-2 text-sm ${
    isDisabled ? "cursor-default text-zinc-600" : isActive ? activeClass : "text-zinc-300"
  }`;
}

interface FloatingPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  openUp: boolean;
}

/**
 * 기준 요소, 화면 크기, 키보드 변화에 맞춰 배치하고 바깥을 누르면 닫는다.
 */
export function useFloatingList({
  isOpen,
  anchorRef,
  itemCount,
  onClose,
}: {
  isOpen: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  itemCount: number;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!isOpen || !anchor) {
      setPosition(null);
      return;
    }
    const needed = Math.min(MAX_LIST_HEIGHT, itemCount * ESTIMATED_ITEM_HEIGHT + 8);
    return observePosition(anchor, null, () => {
      const rect = anchor.getBoundingClientRect();
      const bounds = viewportBounds();
      const width = Math.min(Math.max(144, rect.width), bounds.right - bounds.left);
      const pos = placeFloating(rect, { width, height: needed }, bounds, "bottom", "start", GAP);
      setPosition({
        left: pos.left, width, openUp: pos.up, maxHeight: Math.min(MAX_LIST_HEIGHT, pos.maxHeight),
        ...(pos.up ? { bottom: window.innerHeight - Math.min(rect.top - GAP, bounds.bottom) } : { top: pos.top }),
      });
    });
  }, [isOpen, itemCount, anchorRef]);

  useEffect(() => {
    if (!isOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (anchorRef.current?.contains(target) || listRef.current?.contains(target)) return;
      onCloseRef.current();
    }
    // 목록이 기준 요소에서 떨어져 떠 보이지 않도록 바깥이 움직이면 닫는다(목록 안 스크롤은 제외).
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isOpen, anchorRef]);

  const motionProps = position
    ? {
        ...revealFrom(position.openUp ? "bottom" : "top"),
        style: {
          position: "fixed",
          left: position.left,
          top: position.top,
          bottom: position.bottom,
          width: position.width,
          maxHeight: position.maxHeight,
          transformOrigin: position.openUp ? "50% 100%" : "50% 0%",
        } satisfies CSSProperties,
      }
    : null;

  return { listRef, motionProps };
}

/** 키보드로 고르는 항목이 목록 밖으로 나가지 않게 따라 스크롤한다. */
export function useScrollActiveIntoView(isOpen: boolean, activeElementId: string | null) {
  useEffect(() => {
    if (!isOpen || !activeElementId) return;
    document.getElementById(activeElementId)?.scrollIntoView({ block: "nearest" });
  }, [isOpen, activeElementId]);
}
