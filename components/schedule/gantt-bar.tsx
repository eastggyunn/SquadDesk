"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import type { BarLayout } from "./gantt-utils";
import { SPRING } from "@/lib/motion";
import { SurfaceAnchor } from "@/components/ui/surface-anchor";

/** 막대를 스쳐 지나갈 때 툴팁이 깜빡이지 않도록 첫 표시 전에 기다리는 시간. */
const TOOLTIP_DELAY_MS = 300;
/** 툴팁이 막 닫힌 직후 다른 막대로 옮기면 기다리지 않고 바로 띄운다(막대를 훑어볼 때). */
let lastTooltipHiddenAt = 0;

interface GanttBarProps {
  layout: BarLayout;
  colorClassName: string;
  /** 서랍 배경과 공유하는 layoutId(surfaceLayoutId) — 칸반 카드와 같은 방식으로 막대에서 서랍이 이어진다. */
  surfaceLayoutId: string;
  /** 이 막대의 작업이 지금 서랍으로 열려 있는지 — 열린 동안 막대가 잠시 사라진다. */
  isExpanded: boolean;
  onClick: () => void;
}

export function GanttBar({ layout, colorClassName, surfaceLayoutId, isExpanded, onClick }: GanttBarProps) {
  /** 툴팁 위치 — 값이 있으면 툴팁이 떠 있다. */
  const [tooltipPos, setTooltipPos] = useState<{ left: number; top: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const hoverTimerRef = useRef<number>();
  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  // 툴팁은 body로 포털되어 고정 좌표에 떠 있으므로, 간트를 스크롤하면 막대와 어긋나기 전에 닫는다.
  const isTooltipShown = tooltipPos !== null;
  useEffect(() => {
    if (!isTooltipShown) return;
    const hide = () => setTooltipPos(null);
    window.addEventListener("scroll", hide, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  }, [isTooltipShown]);

  function handleMouseEnter() {
    const isWarm = Date.now() - lastTooltipHiddenAt < TOOLTIP_DELAY_MS;
    // 위치는 실제로 띄울 때 잰다 — 스쳐 지나간 막대에서는 레이아웃을 읽지 않는다.
    hoverTimerRef.current = window.setTimeout(() => {
      const rect = barRef.current?.getBoundingClientRect();
      if (rect) setTooltipPos({ left: rect.left + rect.width / 2, top: rect.top });
    }, isWarm ? 0 : TOOLTIP_DELAY_MS);
  }

  function handleMouseLeave() {
    window.clearTimeout(hoverTimerRef.current);
    if (tooltipPos) lastTooltipHiddenAt = Date.now();
    setTooltipPos(null);
  }

  return (
    <div
      className="absolute inset-y-0 flex items-center"
      style={{ left: layout.left, width: layout.width }}
    >
      <SurfaceAnchor layoutId={surfaceLayoutId} radius={12} isExpanded={isExpanded} className="w-full">
      <motion.div
        ref={barRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={onClick}
        whileHover={{ scale: 1.06 }}
        transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
        className={`h-6 w-full cursor-pointer rounded-full shadow-sm ${colorClassName}`}
      />
      </SurfaceAnchor>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {tooltipPos && (
              // 위치(translate)는 바깥 div가 맡고, 안쪽 motion.div는 y·scale만 움직인다 — 같은 transform을 두고 다투지 않게.
              <div
                key="gantt-tooltip"
                className="pointer-events-none fixed z-50"
                style={{
                  left: tooltipPos.left,
                  top: tooltipPos.top,
                  transform: "translate(-50%, calc(-100% - 10px))",
                }}
              >
                <motion.div
                  initial={{ opacity: 0, y: 4, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.95, transition: SPRING.exit }}
                  transition={SPRING.popover}
                  className="origin-bottom whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs shadow-xl"
                >
                  <p className="font-medium text-zinc-50">{layout.title}</p>
                  <p className="mt-0.5 text-zinc-400">{layout.rangeLabel}</p>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
