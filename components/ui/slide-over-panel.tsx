"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FADE, OVERLAY_EXIT, SPRING } from "@/lib/motion";
import { useOverlayDepth } from "@/lib/store/overlay-store";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { ModalPortal } from "./modal-portal";


interface SlideOverPanelProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  widthClassName?: string;
  ariaLabel?: string;
}

export function SlideOverPanel({
  open,
  onClose,
  children,
  widthClassName = "max-w-[520px]",
  ariaLabel,
}: SlideOverPanelProps) {
  useOverlayDepth(open);

  // body로 포털한다 — 뒤 화면(DepthContainer)이 물러날 때 서랍까지 같이 작아지지 않게.
  return (
    <ModalPortal>
      <AnimatePresence>
        {open && (
          <SlideOverPanelContent
            onClose={onClose}
            widthClassName={widthClassName}
            ariaLabel={ariaLabel}
          >
            {children}
          </SlideOverPanelContent>
        )}
      </AnimatePresence>
    </ModalPortal>
  );
}

function SlideOverPanelContent({
  onClose,
  children,
  widthClassName,
  ariaLabel,
}: Omit<SlideOverPanelProps, "open">) {
  useEscapeKey(onClose);

  return (
    <>
      <motion.div
        key="slide-over-backdrop"
        className="fixed inset-0 z-50 bg-black/50"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
        onClick={onClose}
      />

      {/* 협업툴답게 차분하게: 오른쪽에서 24px만 들어오며 나타나고, 닫을 때는 그 자리에서 빠르게 사라진다. */}
      <motion.div
        key="slide-over-panel"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        // 휴대폰은 화면 전체를 덮는다 — 둥근 떠 있는 판의 여백은 좁은 화면에서 입력칸만 좁힌다. 노치·홈 표시줄만큼 안쪽을 띄운다.
        className={`fixed inset-0 z-50 flex w-full flex-col bg-zinc-900 md:inset-auto md:bottom-3 md:right-3 md:top-3 md:w-[calc(100%-1.5rem)] ${widthClassName} md:rounded-3xl md:border md:border-zinc-800 md:shadow-2xl`}
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, transition: OVERLAY_EXIT }}
        transition={SPRING.sheet}
      >
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] md:rounded-3xl md:p-6">
          {children}
        </div>
      </motion.div>
    </>
  );
}
