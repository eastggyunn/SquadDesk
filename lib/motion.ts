import type { Transition } from "framer-motion";

export const EASE_UI = [0.22, 1, 0.36, 1] as const;
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const EASE_EXIT = [0.4, 0, 0.6, 1] as const;
const EASE_SPRING = [0.2, 0.83, 0.25, 1.12] as const;

export function motionActive() {
  return document.documentElement.dataset.motion !== "off" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const SPRING = {
  sheet: { duration: 0.22, ease: EASE_UI },
  modal: { duration: 0.22, ease: EASE_UI },
  popover: { duration: 0.24, ease: EASE_OUT },
  collapse: { duration: 0.22, ease: EASE_UI },
  exit: { duration: 0.18, ease: EASE_EXIT },
} as const satisfies Record<string, Transition>;

export const SIDEBAR_SPRING = {
  arrow: { duration: 0.31, ease: [0.18, 0.82, 0.24, 1.35] },
  highlight: { duration: 0.38, ease: EASE_SPRING },
} as const satisfies Record<string, Transition>;

export const PANEL_MS = 380;
export const PANEL_CSS_EASE = "cubic-bezier(.2, .83, .25, 1.12)";
export const PANEL_ROW_MS = 280;
export const SIDEBAR_ROW_STAGGER = { start: 0.019, step: 0.022 } as const;
export const RAIL_ICON_HOVER = { on: { y: -1, scale: 1.08 }, off: { y: 0, scale: 1 } } as const;

export const COMMAND_SPRING = {
  press: { stiffness: 520, damping: 34, mass: 0.6 },
  open: { type: "spring", stiffness: 300, damping: 28, mass: 1 },
  swap: { duration: 0.22, ease: EASE_UI },
} as const;

export const DROPDOWN_SPRING = {
  check: { duration: 0.28, ease: EASE_SPRING },
  chevron: SIDEBAR_SPRING.arrow,
} as const;

export function revealFrom(edge: "top" | "bottom") {
  const y = edge === "top" ? -4 : 4;
  return {
    initial: { opacity: 0, transform: `translateY(${y}px) scale(.985, .985)` },
    animate: { opacity: 1, transform: "translateY(0px) scale(1, 1)" },
    exit: {
      opacity: 0,
      transform: `translateY(${y}px) scale(.985, .88)`,
      pointerEvents: "none",
      transition: { duration: 0.18, ease: [0.4, 0, 0.55, 1] },
    },
    transition: { duration: 0.18, ease: EASE_UI },
  } as const;
}

export function dropdownRow(index: number) {
  return {
    initial: { opacity: 0, y: -4 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, delay: 0.019 + index * 0.022, ease: [0.2, 0.72, 0.25, 1] },
  } as const;
}

export const ITEM_FADE = {
  initial: { opacity: 0, y: 5 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.21, ease: EASE_UI },
} as const;

export const OVERLAY_EXIT = { duration: 0.165, ease: EASE_EXIT } as const;
export const MODAL_MOTION = {
  initial: { opacity: 0, y: 8, scale: 0.985 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 8, scale: 0.985, transition: OVERLAY_EXIT },
  transition: SPRING.modal,
} as const;

export const DRAWER_EXIT = { duration: 0.2, ease: [0.45, 0, 0.62, 1] } as const;

export const POPOVER_MOTION = {
  initial: { opacity: 0, y: -7, scale: 0.96 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -7, scale: 0.96, transition: SPRING.exit },
  transition: SPRING.popover,
} as const;

export const SETTINGS_MOTION = {
  initial: { opacity: 0, x: -5, y: 5, scale: 0.97 },
  animate: { opacity: 1, x: 0, y: 0, scale: 1 },
  exit: { opacity: 0, x: -5, y: 5, scale: 0.97, transition: SPRING.exit },
  transition: { duration: 0.22, ease: EASE_OUT },
} as const;

export const FADE = { duration: 0.22, ease: [0.25, 0.1, 0.25, 1] } as const;

export const STACK_SPRING = {
  push: { duration: 0.42, ease: EASE_OUT },
  pop: { duration: 0.34, ease: EASE_OUT },
  height: { duration: 0.38, ease: EASE_OUT },
} as const satisfies Record<string, Transition>;
export const STACK_PARALLAX = 0.3;

export const LIST_MOTION = { duration: 0.215, ease: [0.22, 0.77, 0.26, 1] } as const;
export const MONTH_MOTION = { duration: 0.21, ease: [0.2, 0.75, 0.3, 1] } as const;

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const tween = (from: number, to: number, t: number) => from + (to - from) * t;

export function spring(t: number, damping: number, frequency: number) {
  if (t >= 1) return 1;
  return 1 - Math.exp(-damping * t) *
    (Math.cos(frequency * t) + (damping / frequency) * Math.sin(frequency * t));
}

export function animateFrames(duration: number, render: (progress: number) => void) {
  let frame = 0;
  let start: number | undefined;

  function tick(now: number) {
    start ??= now;
    const progress = motionActive() && duration ? Math.min((now - start) / duration, 1) : 1;
    render(progress);
    if (progress < 1) frame = requestAnimationFrame(tick);
  }

  if (duration && motionActive()) frame = requestAnimationFrame(tick);
  else render(1);
  return () => cancelAnimationFrame(frame);
}
