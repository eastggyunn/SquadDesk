"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { POPOVER_MOTION, SETTINGS_MOTION } from "@/lib/motion";

import { observePosition, placeFloating, viewportBounds } from "@/lib/floating-position";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { useFocusScope, isTopScope } from "@/lib/hooks/use-focus-scope";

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
  settings?: boolean;
  children: ReactNode;
}

export function AnchoredPopover({
  open,
  onClose,
  anchorRef,
  placement = "top",
  align = "start",
  widthClassName = "w-64",
  padded = true,
  settings = false,
  children,
}: AnchoredPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const popup = popoverRef.current;
    if (popup) popup.inert = !open;
    const anchor = anchorRef.current;
    const surface = popoverRef.current;
    if (!open || !anchor || !surface) return;
    return observePosition(anchor, surface, () => {
      const pos = placeFloating(anchor.getBoundingClientRect(),
        { width: surface.offsetWidth, height: surface.scrollHeight + 2 }, viewportBounds(), placement, align);
      Object.assign(surface.style, {
        left: pos.left + "px", top: pos.top + "px", maxWidth: pos.maxWidth + "px",
        maxHeight: pos.maxHeight + "px", transformOrigin: pos.transformOrigin,
      });
    });
  }, [open, placement, align, anchorRef]);
  useFocusScope(popoverRef, open, "popover", anchorRef);
  useEscapeKey(onClose, open);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || !isTopScope(popoverRef.current)) return;
      if (anchorRef.current?.contains(target) || popoverRef.current?.contains(target) || target.closest('[role="listbox"]')) return;
      onClose();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, onClose, anchorRef]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          data-popover
          tabIndex={-1}
          {...(settings ? SETTINGS_MOTION : POPOVER_MOTION)}
          style={{ position: "fixed" }}
          className={`z-[80] ${widthClassName} max-w-[calc(100vw-1rem)] overflow-auto overscroll-contain rounded-2xl border border-zinc-800 bg-surface-popover shadow-panel ${
            padded ? "p-3" : ""
          }`}
        >
          <AnimatePresence initial={false}><div key="content">{children}</div></AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
