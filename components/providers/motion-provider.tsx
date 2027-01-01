"use client";

import { MotionConfig, MotionGlobalConfig } from "framer-motion";
import { useInsertionEffect, useLayoutEffect, type ReactNode } from "react";
import { observeSystemMotion, useFullMotion } from "@/lib/hooks/use-glass";

export function MotionProvider({ children }: { children: ReactNode }) {
  const { isEnabled } = useFullMotion();
  useInsertionEffect(() => {
    MotionGlobalConfig.skipAnimations = document.documentElement.dataset.motion === "off";
  }, [isEnabled]);
  useLayoutEffect(() => {
    const sync = () => {
      const disabled = document.documentElement.dataset.motion === "off";
      MotionGlobalConfig.skipAnimations = disabled;
      if (disabled) {
        for (const animation of document.getAnimations()) {
          if (animation.effect?.getComputedTiming().endTime === Infinity) continue;
          try { animation.finish(); } catch { animation.cancel(); }
        }
      }
    };
    const observer = new MutationObserver(sync);
    const stop = observeSystemMotion();
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    sync();
    return () => {
      observer.disconnect();
      stop();
      MotionGlobalConfig.skipAnimations = false;
    };
  }, []);

  return <MotionConfig reducedMotion={isEnabled ? "never" : "always"}>{children}</MotionConfig>;
}
