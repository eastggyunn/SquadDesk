"use client";

import { useLayoutEffect, useRef } from "react";
import { motionActive } from "@/lib/motion";

/** 선택 배경 하나를 그룹에 유지한다. 눌린 버튼의 일시적인 scale은 위치 계산에서 제외한다. */
export function SegmentedIndicator({ value }: { value: string | boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const slide = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const pill = ref.current!;
    const group = pill.parentElement!;
    const button = group.querySelector<HTMLElement>(
      ':scope > button:is([aria-pressed="true"], [aria-selected="true"], [aria-checked="true"])'
    );
    if (!button) {
      pill.hidden = true;
      return;
    }

    const place = (animate: boolean) => {
      const { offsetWidth: width, offsetHeight: height, offsetLeft: left, offsetTop: top } = button;
      if (!width || !height) return;
      const end = "translateX(" + left + "px)";
      if (!pill.hidden && pill.style.transform === end && pill.offsetWidth === width &&
          pill.offsetHeight === height && pill.offsetTop === top) return;
      // 연속 클릭하면 이전 목표가 아닌 지금 보이는 위치와 폭에서 이어간다.
      const previousWidth = pill.style.width ? pill.offsetWidth : 0;
      const current = new DOMMatrixReadOnly(getComputedStyle(pill).transform);
      slide.current?.cancel();
      pill.hidden = false;
      Object.assign(pill.style, { top: top + "px", width: width + "px", height: height + "px", transform: end });
      if (animate && previousWidth && motionActive()) {
        const start = "translateX(" + current.m41 + "px) scaleX(" + current.a * previousWidth / width + ")";
        slide.current = pill.animate([{ transform: start }, { transform: end }], {
          duration: 350, easing: "cubic-bezier(.32, .05, .18, 1)",
        });
      }
    };

    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(group);
    group.querySelectorAll(":scope > button").forEach(item => observer.observe(item));
    return () => observer.disconnect();
  }, [value]);

  return (
    <span ref={ref} data-segment-indicator aria-hidden="true"
      className="pointer-events-none absolute left-0 origin-left rounded-lg border border-zinc-700 bg-zinc-50/[0.13] shadow-sm" />
  );
}
