"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { POPOVER_MOTION } from "@/lib/motion";

interface Coords {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

interface AnchoredPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  /** "right"는 트리거 오른쪽 옆으로 연다(왼쪽 레일 버튼용) — 이때 align은 세로 기준(start=위, end=아래 맞춤). */
  placement?: "top" | "bottom" | "right";
  /** "end"면 트리거 오른쪽 끝에 맞춰 왼쪽으로 펼친다 — 화면 오른쪽 가장자리의 버튼용. */
  align?: "start" | "end";
  widthClassName?: string;
  /** false면 안쪽 여백 없이 — 안에 StackPanel처럼 자기 머리말·여백을 가진 패널을 넣을 때. */
  padded?: boolean;
  children: ReactNode;
}

const GAP = 8;
/** 화면 가장자리와 띄우는 최소 거리 — 좁은 화면(휴대폰)에서 팝업이 밖으로 잘리지 않게 이만큼 안으로 민다. */
const VIEWPORT_INSET = 8;

export function AnchoredPopover({
  open,
  onClose,
  anchorRef,
  placement = "top",
  align = "start",
  widthClassName = "w-64",
  padded = true,
  children,
}: AnchoredPopoverProps) {
  const [coords, setCoords] = useState<Coords | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function updatePosition() {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;

      if (placement === "right") {
        const vertical = align === "end" ? { bottom: window.innerHeight - rect.bottom } : { top: rect.top };
        setCoords({ left: rect.right + GAP, ...vertical });
        return;
      }
      const horizontal = align === "end" ? { right: window.innerWidth - rect.right } : { left: rect.left };
      if (placement === "top") {
        setCoords({ ...horizontal, bottom: window.innerHeight - rect.top + GAP });
      } else {
        setCoords({ ...horizontal, top: rect.bottom + GAP });
      }
    }

    updatePosition();

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (anchorRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      onClose();
    }

    function handleKeyDown(event: KeyboardEvent) {
      // 안쪽(StackPanel 뒤로 가기·Select 등)이 이미 Esc를 처리했으면 팝오버는 그대로 둔다.
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault(); // 팝오버만 닫고, 바깥 서랍·모달은 남긴다(useEscapeKey가 확인한다).
        onClose();
      }
    }

    // 팝오버 안쪽 목록을 스크롤할 때는 닫지 않는다 — 바깥(페이지)이 스크롤될 때만 위치가 어긋난다.
    function handleScroll(event: Event) {
      if (popoverRef.current?.contains(event.target as Node)) return;
      onClose();
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", handleScroll, true);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", handleScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placement, align]);

  // 그려진 폭을 재서 화면 밖으로 나가면 안으로 민다(휴대폰 서랍의 레일 팝업·오른쪽 끝 알림 등).
  useLayoutEffect(() => {
    const width = popoverRef.current?.offsetWidth;
    if (!coords || !width) return;
    const limit = window.innerWidth - VIEWPORT_INSET - width;
    if (coords.left !== undefined && coords.left > limit) {
      setCoords({ ...coords, left: Math.max(VIEWPORT_INSET, limit) });
    } else if (coords.right !== undefined && coords.right > limit) {
      setCoords({ ...coords, right: Math.max(VIEWPORT_INSET, limit) });
    }
  }, [coords]);

  if (typeof document === "undefined") return null;

  // 모든 팝업은 Stack panel과 같은 모양·움직임 — 불투명한 둥근 패널이 누른 버튼 쪽에서 살짝(97%→100%) 커지며
  // 나타나고, 닫힐 땐 그 자리에서 짧게 사라진다. 흐림(backdrop-filter)은 쓰지 않아 열고 닫을 때 가볍다.
  const transformOrigin =
    placement === "right"
      ? `0% ${align === "end" ? "100%" : "0%"}`
      : `${align === "end" ? "100%" : "50%"} ${placement === "top" ? "100%" : "0%"}`;

  return createPortal(
    <AnimatePresence>
      {open && coords && (
        <motion.div
          ref={popoverRef}
          {...POPOVER_MOTION}
          style={{
            position: "fixed",
            left: coords.left,
            right: coords.right,
            top: coords.top,
            bottom: coords.bottom,
            transformOrigin,
          }}
          className={`z-[80] ${widthClassName} max-w-[calc(100vw-1rem)] overflow-hidden rounded-2xl border border-zinc-800 bg-surface-popover shadow-panel ${
            padded ? "p-3" : ""
          }`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
