"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { motion } from "framer-motion";
import { HoverHighlight } from "@/components/ui/hover-highlight";
import { DROPDOWN_SPRING, RAIL_ICON_HOVER } from "@/lib/motion";
import { useFullMotion } from "@/lib/hooks/use-glass";
import { createPortal } from "react-dom";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ProgressFill } from "@/components/ui/progress-fill";

/**
 * 화면별 글래스 패널. 레일 옆 패널 자리는 Sidebar가 들고 있고, 각 화면은 <ContextPanel>로
 * 자기 하위 항목(채널·스프린트·버그 상태 등)을 그 자리에 포털한다. 하위 항목이 없는
 * 화면(대시보드·멤버 등)은 아무것도 넣지 않으므로 패널이 접혀 사라진다.
 */
interface ContextPanelState {
  slot: HTMLElement | null;
  setSlot: (node: HTMLElement | null) => void;
  hasPanel: boolean;
  setHasPanel: (value: boolean) => void;
}

const ContextPanelContext = createContext<ContextPanelState | null>(null);

/**
 * 패널이 빠진 뒤 실제로 접기까지 기다리는 시간(ms). 화면을 옮길 때 새 화면의 패널이 데이터를 불러온 뒤에야
 * 붙는 경우(빌드 등) 패널이 닫혔다 곧바로 다시 열리지 않게 한다. 패널이 없는 화면은 이만큼 늦게 접힌다.
 */
const PANEL_CLOSE_GRACE_MS = 250;

export function ContextPanelProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [hasPanel, setHasPanelNow] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const setHasPanel = useCallback((value: boolean) => {
    window.clearTimeout(closeTimer.current);
    if (value) setHasPanelNow(true);
    else closeTimer.current = window.setTimeout(() => setHasPanelNow(false), PANEL_CLOSE_GRACE_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  return (
    <ContextPanelContext.Provider value={{ slot, setSlot, hasPanel, setHasPanel }}>
      {children}
    </ContextPanelContext.Provider>
  );
}

function useContextPanelState() {
  const state = useContext(ContextPanelContext);
  if (!state) throw new Error("ContextPanelProvider 안에서만 쓸 수 있습니다.");
  return state;
}

/** Sidebar 전용 — 패널 자리(ref)와 지금 화면이 패널을 쓰는지. */
export function useContextPanelHost() {
  const { setSlot, hasPanel } = useContextPanelState();
  return { slotRef: setSlot, hasPanel };
}

/**
 * 패널 안에서 마우스·포커스가 머무는 항목 — 섹션이 달라도 배경 하나가 항목 사이를 미끄러진다.
 * 작은 저장소에 두고 항목마다 "내가 그 항목인가"만 구독해, 옮겨 갈 때 앞뒤 두 항목만 다시 그린다.
 */
function createHoverStore() {
  let hovered: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => hovered,
    set(id: string | null) {
      if (hovered === id) return;
      hovered = id;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
type HoverStore = ReturnType<typeof createHoverStore>;
const PanelHoverContext = createContext<HoverStore | null>(null);

const noopSubscribe = () => () => {};

/** 화면이 자기 하위 항목을 레일 옆 글래스 패널에 그린다. 한 화면에 하나만 둔다. */
export function ContextPanel({ children }: { children: ReactNode }) {
  const { slot, setHasPanel } = useContextPanelState();

  // 화면을 옮길 때 이전 화면의 정리(false)와 새 화면의 등록(true)이 같은 커밋에서 일어나
  // 패널이 닫혔다 열리며 깜빡이지 않는다.
  useEffect(() => {
    setHasPanel(true);
    return () => setHasPanel(false);
  }, [setHasPanel]);

  const [hoverStore] = useState(createHoverStore);
  return slot
    ? createPortal(
        // 화면마다 새로 붙는 묶음 — 이전 화면 항목이 뚝 바뀌지 않게 CSS로 짧게 또렷해진다(globals.css의 animate-content-in).
        <div className="flex animate-content-in flex-col gap-4">
          <PanelHoverContext.Provider value={hoverStore}>{children}</PanelHoverContext.Provider>
        </div>,
        slot
      )
    : null;
}

/** 패널 안 한 묶음 — 작은 제목(선택: 오른쪽 액션) + 항목들. */
export function PanelSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5">
      <div className="flex min-h-7 items-center justify-between gap-2 pb-1 pl-3">
        <h2 className="text-xs text-zinc-500">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** 패널 항목 — 선택되면 살짝 떠오른 버튼, 오른쪽에 건수, (선택) 아래에 진행률 막대. */
export function PanelItem({
  active,
  onClick,
  count,
  progress,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count?: number;
  /** 0~100. 주면 항목 아래에 얇은 진행률 막대를 그린다. */
  progress?: number;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const hoverStore = useContext(PanelHoverContext);
  const isHovered = useSyncExternalStore(
    hoverStore?.subscribe ?? noopSubscribe,
    () => hoverStore?.get() === id,
    () => false
  );
  const setHovered = (next: string | null) => hoverStore?.set(next);
  const { isEnabled: fullMotion } = useFullMotion();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      onPointerEnter={() => setHovered(id)}
      onPointerLeave={() => setHovered(null)}
      onFocus={() => setHovered(id)}
      onBlur={(event) => {
        // 패널 안 다른 항목으로 옮겨 가는 포커스는 그쪽 onFocus가 받는다(배경이 깜빡이지 않게).
        if (!event.relatedTarget?.closest("button[aria-pressed]")) setHovered(null);
      }}
      className={`relative flex w-full flex-col gap-1.5 rounded-xl px-3 py-2 text-left text-sm transition-[color,transform] duration-150 active:scale-[0.98] ${
        active ? "font-medium text-zinc-50" : isHovered ? "text-zinc-100" : "text-zinc-300"
      }`}
    >
      {/* 고른 항목과 마우스가 올라간 항목 뒤 배경. */}
      {active && <HoverHighlight layoutId="panel-active" className="rounded-xl bg-surface-raised shadow-raised" />}
      {isHovered && !active && <HoverHighlight layoutId="panel-hover" className="rounded-xl bg-surface-hover" />}
      <span className="relative flex w-full items-center gap-2.5">
        {icon && (
          <motion.span
            className="flex shrink-0"
            animate={fullMotion && isHovered ? RAIL_ICON_HOVER.on : RAIL_ICON_HOVER.off}
            transition={DROPDOWN_SPRING.check}
          >
            {icon}
          </motion.span>
        )}
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {count !== undefined && (
          <span className="shrink-0 rounded-lg bg-surface-hairline px-[7px] py-0.5 text-[11px] font-normal tabular-nums text-zinc-500">
            <AnimatedNumber value={count} />
          </span>
        )}
      </span>
      {progress !== undefined && (
        <span className="relative h-1 w-full overflow-hidden rounded-full bg-surface-hairline" aria-hidden="true">
          <ProgressFill percent={progress} />
        </span>
      )}
    </button>
  );
}

/** 패널 안 구분선. */
export function PanelDivider() {
  return <div className="mx-1 h-px shrink-0 bg-surface-hairline" />;
}
