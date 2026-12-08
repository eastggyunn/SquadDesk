"use client";

import { useLayoutEffect, useRef } from "react";
import { animateFrames, spring, tween } from "@/lib/motion";

const edgesByGroup = new WeakMap<HTMLElement, { left: number; right: number }>();

export function SegmentedIndicator({ layoutId }: { layoutId: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const indicator = ref.current!;
    const button = indicator.parentElement!;
    const group = button.parentElement!;
    const measure = () => {
      const left = button.getBoundingClientRect().left - group.getBoundingClientRect().left + group.scrollLeft;
      return { left, right: left + button.offsetWidth };
    };
    let target = measure();

    const paint = (left: number, right: number) => {
      indicator.style.transform = `translateX(${left - target.left}px)`;
      indicator.style.width = `${Math.max(0, right - left)}px`;
      edgesByGroup.set(group, { left, right });
    };

    const from = edgesByGroup.get(group);
    const rightward = target.left >= (from?.left ?? target.left);
    if (from) paint(from.left, from.right);
    const stop = animateFrames(from ? 390 : 0, (time) => {
      const fast = spring(time, 8, 14);
      const slow = spring(time, 6, 8);
      paint(
        tween(from?.left ?? target.left, target.left, rightward ? slow : fast),
        tween(from?.right ?? target.right, target.right, rightward ? fast : slow)
      );
    });
    const observer = new ResizeObserver(() => {
      const next = measure();
      if (next.left === target.left && next.right === target.right) return;
      stop();
      target = next;
      paint(target.left, target.right);
    });
    observer.observe(group);
    observer.observe(button);
    return () => {
      stop();
      observer.disconnect();
    };
  }, [layoutId]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 left-0 w-full rounded-lg border border-zinc-700 bg-zinc-800"
    />
  );
}
