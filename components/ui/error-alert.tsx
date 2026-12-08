"use client";

import { AnimatePresence, motion } from "framer-motion";
import { MODAL_MOTION, SPRING } from "@/lib/motion";

export function ErrorAlert({ message, className = "" }: { message: string | null; className?: string }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.p
          role="alert"
          className={`rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400 ${className}`}
          {...MODAL_MOTION}
          exit={{ opacity: 0, y: 8, scale: 0.97, pointerEvents: "none", transition: SPRING.exit }}
        >
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  );
}
