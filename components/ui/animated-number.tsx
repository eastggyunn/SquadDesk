"use client";

import { memo, useLayoutEffect, useRef, useState } from "react";
import { animateFrames, easeOut, tween } from "@/lib/motion";

const format = new Intl.NumberFormat("ko-KR");

export const AnimatedNumber = memo(function AnimatedNumber({ value, className = "" }: { value: number; className?: string }) {
  const previous = useRef(0);
  const [displayed, setDisplayed] = useState(value);

  useLayoutEffect(() => {
    const from = previous.current;
    return animateFrames(420, (progress) => {
      const number = Math.round(tween(from, value, easeOut(progress)));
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
