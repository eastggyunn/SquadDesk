"use client";

import { useRef, type ReactNode } from "react";
import { animate, AnimatePresence, motion, useMotionValue } from "framer-motion";
import { DRAWER_EXIT, FADE, motionActive, SPRING } from "@/lib/motion";
import { useOverlayDepth } from "@/lib/store/overlay-store";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { useIsMobile } from "@/lib/hooks/use-is-mobile";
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
  const isMobile = useIsMobile();
  const canSwipe = useRef(false);
  const y = useMotionValue(0);
  const opacity = useMotionValue(1);

  function resetSwipe() {
    if (motionActive()) {
      animate(y, 0, SPRING.sheet);
      animate(opacity, 1, SPRING.sheet);
    } else {
      y.jump(0);
      opacity.jump(1);
    }
  }

  return (
    <>
      <motion.div
        key="slide-over-backdrop"
        className="fixed inset-0 z-50 motion-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
        onClick={onClose}
      />

      <motion.div
        key="slide-over-panel"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        // 휴대폰은 화면 전체를 덮는다 — 둥근 떠 있는 판의 여백은 좁은 화면에서 입력칸만 좁힌다. 노치·홈 표시줄만큼 안쪽을 띄운다.
        className={`motion-drawer fixed inset-0 z-50 flex w-full flex-col bg-zinc-900 md:inset-auto md:bottom-3 md:right-3 md:top-3 md:w-[calc(100%-1.5rem)] ${widthClassName} md:rounded-3xl md:border md:border-zinc-800 md:shadow-2xl`}
        initial={{ opacity: 0, x: 18 }}
        animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
        exit={{ opacity: 0, x: isMobile ? 0 : 34, y: isMobile ? 34 : 0, scale: isMobile ? 0.985 : 0.98, transition: DRAWER_EXIT }}
        transition={SPRING.sheet}
        style={{ y, opacity }}
        onPointerDownCapture={(event) => {
          const target = event.target as Element;
          canSwipe.current = isMobile && event.pointerType !== "mouse" &&
            !target.closest("button, a, input, textarea, select") && !!target.closest("header, h1, h2");
        }}
        onPan={(_, info) => {
          if (!canSwipe.current || !motionActive() || Math.abs(info.offset.x) > info.offset.y) return;
          y.set(info.offset.y);
          opacity.set(Math.max(0.35, 1 - info.offset.y / 240));
        }}
        onPanEnd={(event, info) => {
          if (!canSwipe.current) return;
          canSwipe.current = false;
          if (event.type !== "pointercancel" && info.offset.y > Math.abs(info.offset.x) &&
            (info.offset.y > 80 || info.velocity.y > 450)) onClose();
          else resetSwipe();
        }}
      >
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] md:rounded-3xl md:p-6">
          {children}
        </div>
      </motion.div>
    </>
  );
}
