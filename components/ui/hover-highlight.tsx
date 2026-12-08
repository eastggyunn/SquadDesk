"use client";

import { useState, type FocusEvent } from "react";
import { motion } from "framer-motion";
import { SIDEBAR_SPRING } from "@/lib/motion";
import { useFullMotion } from "@/lib/hooks/use-glass";

/**
 * 목록에서 고르는(마우스·키보드) 줄 뒤에 깔리는 배경. 줄은 relative여야 하고, 줄 안의 내용은 relative로 이 배경 위에 둔다.
 * layoutId를 주면(레일·사이드 패널) 같은 layoutId끼리 줄 사이를 미끄러져 옮겨 간다 — 설정의 「애니메이션 줄이기」를
 * 켜면 미끄러지지 않고 제자리에 바로 나타난다. 드롭다운 목록은 layoutId 없이 늘 제자리에 둔다.
 */
export function HoverHighlight({ layoutId, dropdown = false, className = "rounded-lg bg-zinc-800" }: { layoutId?: string; dropdown?: boolean; className?: string }) {
  const { isEnabled: fullMotion } = useFullMotion();
  const spanClassName = `pointer-events-none absolute inset-0 ${className}`;
  if (!layoutId || !fullMotion) return <span aria-hidden="true" className={spanClassName} />;
  return <motion.span layoutId={layoutId} transition={dropdown ? { duration: 0.26, ease: [0.2, 0.9, 0.22, 1.12] } : SIDEBAR_SPRING.highlight} aria-hidden="true" className={spanClassName} />;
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
