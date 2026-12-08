"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { OVERLAY_EXIT, SPRING } from "@/lib/motion";

/** 스쳐 지나갈 때는 뜨지 않도록 첫 표시 전에 기다리는 시간. */
const SHOW_DELAY_MS = 500;
/** 툴팁이 닫힌 직후 이 시간 안에 옆 항목으로 옮기면 기다리지 않고 바로 띄운다(아이콘을 훑어볼 때). */
const WARM_WINDOW_MS = 400;
const GAP = 10;
/** 마지막으로 닫힌 툴팁의 시각과 세로 위치 — 옆 항목으로 옮기면 그 자리에서 미끄러져 온다. */
let lastHidden = { at: 0, top: 0 };

/**
 * 오른쪽에 뜨는 글자 툴팁 — 아이콘만 있는 버튼(왼쪽 레일 등)에 붙인다.
 * 마우스를 올리고 잠시 기다리거나 키보드로 포커스하면 뜨고, 누르면 바로 닫힌다.
 * 브라우저 기본 title 툴팁과 겹치지 않도록, 감싼 버튼에는 title 대신 aria-label을 둔다.
 */
export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  // fromY: 옆 툴팁에서 이어받을 때 출발할 세로 거리(px). null이면 제자리에서 새로 나타난다.
  const [position, setPosition] = useState<{ left: number; top: number; fromY: number | null } | null>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // 툴팁은 고정 좌표에 떠 있으므로 스크롤되면 기준과 어긋나기 전에 닫는다.
  const isShown = position !== null;
  useEffect(() => {
    if (!isShown) return;
    const hideNow = () => setPosition(null);
    window.addEventListener("scroll", hideNow, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", hideNow, { capture: true });
  }, [isShown]);

  function show(immediate: boolean) {
    window.clearTimeout(timerRef.current);
    const isWarm = Date.now() - lastHidden.at < WARM_WINDOW_MS;
    timerRef.current = window.setTimeout(
      () => {
        const rect = anchorRef.current?.getBoundingClientRect();
        if (!rect) return;
        const top = rect.top + rect.height / 2;
        setPosition({ left: rect.right + GAP, top, fromY: isWarm ? lastHidden.top - top : null });
      },
      immediate || isWarm ? 0 : SHOW_DELAY_MS
    );
  }

  function hide() {
    window.clearTimeout(timerRef.current);
    if (position) lastHidden = { at: Date.now(), top: position.top };
    setPosition(null);
  }

  return (
    <span
      ref={anchorRef}
      className="flex"
      // 터치 기기는 누를 때 mouseenter가 따라와 손을 뗀 뒤에도 툴팁이 남는다 — 마우스가 실제로 올라올 때만 띄운다.
      onPointerEnter={(event) => event.pointerType === "mouse" && show(false)}
      onPointerLeave={hide}
      // 키보드로 옮겨 다닐 때는 기다리지 않는다 — 포커스가 곧 "이게 뭔지 알려 달라"는 뜻이다.
      onFocus={(event) => event.target.matches(":focus-visible") && show(true)}
      onBlur={hide}
      onMouseDown={hide}
    >
      {children}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {position && (
              // 위치(translate)는 바깥 div가, 등장 움직임(x·scale)은 안쪽 motion.div가 맡는다.
              <div
                role="tooltip"
                className="pointer-events-none fixed z-[90]"
                style={{ left: position.left, top: position.top, transform: "translateY(-50%)" }}
              >
                {/* 아이콘을 훑으면 한 툴팁이 따라 미끄러지는 것처럼 — 새 툴팁은 이전 자리에서 출발하고,
                    이전 툴팁은 겹쳐 보이지 않게 아주 짧게 사라진다. */}
                <motion.div
                  initial={
                    position.fromY === null
                      ? { opacity: 0, x: -4, y: 0, scale: 0.96 }
                      : { opacity: 1, x: 0, y: position.fromY, scale: 1 }
                  }
                  animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -4, scale: 0.96, transition: OVERLAY_EXIT }}
                  transition={SPRING.popover}
                  className="glass-dark origin-left whitespace-nowrap rounded-lg bg-rail px-2.5 py-1.5 text-xs font-medium text-rail-fg shadow-rail"
                >
                  {label}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </span>
  );
}
