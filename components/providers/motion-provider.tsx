"use client";

import { MotionConfig } from "framer-motion";
import type { ReactNode } from "react";

/** OS의 '동작 줄이기'(윈도우 '애니메이션 효과' 끔 등)와 상관없이 항상 모든 애니메이션을 재생한다. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="never">{children}</MotionConfig>;
}
