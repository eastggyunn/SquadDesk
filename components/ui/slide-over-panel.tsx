"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { animate, AnimatePresence, motion, useIsPresent, useMotionValue } from "framer-motion";
import { animateFrames, DRAWER_EXIT, FADE, motionActive, SPRING } from "@/lib/motion";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { useIsMobile } from "@/lib/hooks/use-is-mobile";
import { ModalPortal } from "./modal-portal";


interface SlideOverPanelProps {
  open: boolean;
  onClose: () => void | boolean;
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

  return (
    <ModalPortal open={open}>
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
  const isPresent = useIsPresent();
  const canSwipe = useRef(false);
  const y = useMotionValue(0);
  const sheet = useRef<HTMLDivElement>(null);

  // 처음 여는 폼의 렌더링이 길어져도 다음 그림에서 이동 거리를 한꺼번에 따라잡지 않는다.
  useLayoutEffect(() => {
    const panel = sheet.current;
    if (!panel || isMobile || !isPresent || !motionActive()) return;
    const duration = 260;
    const entrance = panel.animate(
      [{ opacity: 0, translate: "18px 0" }, { opacity: 1, translate: "0 0" }],
      { duration, easing: "cubic-bezier(.27, .08, .22, 1)", fill: "both" }
    );
    entrance.pause();
    const stop = animateFrames(duration, progress => {
      if (progress >= 1) entrance.cancel();
      else entrance.currentTime = progress * duration;
    }, 22);
    return () => {
      stop();
      entrance.cancel();
    };
  }, [isMobile, isPresent]);

  function resetSwipe() {
    if (motionActive()) {
      animate(y, 0, SPRING.sheet);
    } else {
      y.jump(0);
    }
  }

  return (
    <>
      <motion.div
        key="slide-over-backdrop"
        className="fixed inset-0 z-50 bg-[#202340]/25"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
        onClick={onClose}
      />

      <motion.div
        key="slide-over-panel"
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        // 휴대폰은 화면 전체를 덮는다 — 둥근 떠 있는 판의 여백은 좁은 화면에서 입력칸만 좁힌다. 노치·홈 표시줄만큼 안쪽을 띄운다.
        className={`motion-drawer fixed inset-0 z-50 flex w-full flex-col bg-zinc-900 md:inset-auto md:bottom-3 md:right-3 md:top-3 md:w-[calc(100%-1.5rem)] ${widthClassName} md:rounded-3xl md:border md:border-zinc-800 md:shadow-2xl`}
        initial={isMobile ? { opacity: 0 } : false}
        animate={{ opacity: 1, x: 0, y: 0 }}
        variants={{ closing: () => ({ opacity: 0, x: isMobile ? 0 : 34, y: isMobile ? Math.max(34, y.get() + 40) : 0, transition: DRAWER_EXIT }) }}
        exit="closing"
        transition={SPRING.sheet}
        style={{ y }}
        onPointerDownCapture={(event) => {
          const target = event.target as Element;
          canSwipe.current = isMobile && event.pointerType !== "mouse" &&
            !target.closest("button, a, input, textarea, select") && !!target.closest("header, h1, h2");
        }}
        onPan={(_, info) => {
          if (!canSwipe.current || !motionActive() || Math.abs(info.offset.x) > info.offset.y) return;
          y.set(info.offset.y);
        }}
        onPanEnd={(event, info) => {
          if (!canSwipe.current) return;
          canSwipe.current = false;
          if (event.type !== "pointercancel" && info.offset.y > Math.abs(info.offset.x) &&
            (info.offset.y > 80 || info.velocity.y > 450)) {
            // 저장 중이거나 닫기를 취소한 폼은 끌어내린 위치에 남겨 두지 않는다.
            const accepted = onClose();
            if (accepted !== false) return;
          }
          resetSwipe();
        }}
      >
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] md:rounded-3xl md:p-6">
          {children}
        </div>
      </motion.div>
    </>
  );
}
