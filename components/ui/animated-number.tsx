"use client";

import { memo, useLayoutEffect, useRef, useState } from "react";
import { animateFrames, easeOut, tween } from "@/lib/motion";

const format = new Intl.NumberFormat("ko-KR");

export const AnimatedNumber = memo(function AnimatedNumber({ value, className = "" }: { value: number; className?: string }) {
  const previous = useRef(value);
  const [displayed, setDisplayed] = useState(value);

  useLayoutEffect(() => {
    const from = previous.current;
    if (from === value) return;
    return animateFrames(420, (progress) => {
      const number = Math.round(tween(from, value, easeOut(progress)));
      if (number === previous.current) return;
      previous.current = number;
      setDisplayed(number);
    });
  }, [value]);

  return (
    <span className={`tabular-nums ${className}`}>
      <span className="sr-only">{format.format(value)}</span>
      <span aria-hidden="true">{format.format(displayed)}</span>
    </span>
  );
});
