"use client";

import { useState, type FocusEvent } from "react";
import { motion } from "framer-motion";
import { DROPDOWN_SPRING } from "@/lib/motion";

/**
 * 목록에서 고르는(마우스·키보드) 줄 뒤에 깔리는 배경. 같은 layoutId끼리는 줄 사이를 미끄러져 옮겨 간다.
 * 줄은 relative여야 하고, 줄 안의 내용은 relative로 이 배경 위에 둔다. 드롭다운·팝오버·사이드 패널이 함께 쓴다.
 */
export function HoverHighlight({ layoutId, className = "rounded-lg bg-zinc-800" }: { layoutId: string; className?: string }) {
  return (
    <motion.span
      layoutId={layoutId}
      transition={DROPDOWN_SPRING.highlight}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 ${className}`}
    />
  );
}

/**
 * 마우스·키보드 포커스가 머무는 줄을 기억한다. 목록에 listProps를, 줄마다 itemProps(id)를 펼치고
 * hovered === id인 줄에 <HoverHighlight>를 그린다. 목록을 벗어나면 배경이 사라진다.
 */
export function useHoverTarget() {
  const [hovered, setHovered] = useState<string | null>(null);
  return {
    hovered,
    listProps: {
      onPointerLeave: () => setHovered(null),
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHovered(null);
      },
    },
    itemProps: (id: string) => ({
      onPointerEnter: () => setHovered(id),
      onFocus: () => setHovered(id),
    }),
  };
}
