"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { animate, motion, stagger } from "framer-motion";
import { ChevronsLeft, LogOut, Sparkles, Sunset } from "lucide-react";
import { DROPDOWN_SPRING, RAIL_ICON_HOVER, SIDEBAR_ROW_STAGGER, SIDEBAR_SPRING } from "@/lib/motion";
import { HoverHighlight, useHoverTarget } from "@/components/ui/hover-highlight";
import type { CurrentUser } from "@/lib/supabase/current-user";
import { logout } from "@/lib/supabase/auth-actions";
import { getAvatarColor } from "@/lib/avatar-color";
import { clearPersistedStores } from "@/lib/store/clear-persisted-stores";
import { HydrationGate } from "@/components/ui/hydration-gate";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { Tooltip } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import { useGlass, useLiveBackdropSetting } from "@/lib/hooks/use-glass";
import { ProjectSwitcher } from "./project-switcher";
import { BrandMark } from "./brand-mark";
import { useContextPanelHost } from "./context-panel";
import { NAV_ITEMS, isNavItemActive } from "./nav-items";
import { useOpenBugCount } from "@/lib/hooks/use-open-bug-count";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";

const APP_VERSION_LABEL = "v0.1.0 · Dev Build";
const PANEL_WIDTH = 240;
const PANEL_GAP = 14;
const NARROW_SCREEN_MAX = 1099;

/**
 * 왼쪽 내비게이션.
 * - 어두운 레일: 마크 · 프로젝트 전환 · 화면 메뉴 · (패널 접기) · 내 프로필. 앱 어디서나 같다.
 * - 글래스 패널: 지금 화면의 하위 항목(채널·스프린트·버그 상태 등). 화면이 <ContextPanel>로
 *   채울 때만 열리고, 대시보드·멤버처럼 하위 항목이 없는 화면에서는 접혀 사라진다.
 */
export function Sidebar({ currentUser }: { currentUser: CurrentUser | null }) {
  const pathname = usePathname();
  const { slotRef, hasPanel } = useContextPanelHost();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const openBugCount = useOpenBugCount();
  const hasMounted = useHasMounted();
  const bugBadge = hasMounted && openBugCount > 0 ? openBugCount : null;
  const isPanelOpen = hasPanel && !isCollapsed;
  const panelRef = useRef<HTMLElement>(null);
  const slotElementRef = useRef<HTMLDivElement | null>(null);
  // 패널 자리는 ContextPanel(포털 대상)과 줄 애니메이션이 같이 쓴다. 매 렌더 새 함수가 되면 자리가 null→노드로 다시 잡히므로 고정한다.
  const setSlotElement = useCallback(
    (node: HTMLDivElement | null) => {
      slotElementRef.current = node;
      slotRef(node);
    },
    [slotRef]
  );
  const wasPanelOpen = useRef(isPanelOpen);

  // 좁은 화면(노트북 분할 등)에서는 패널이 본문을 너무 눌러 접힌 채로 시작한다 — 레일 버튼으로 펼칠 수 있다.
  useEffect(() => {
    if (window.matchMedia(`(max-width: ${NARROW_SCREEN_MAX}px)`).matches) setIsCollapsed(true);
  }, []);

  // 가려진 패널은 inert로 포커스·클릭을 막는다. React 18은 inert 속성을 DOM에 쓰지 않고,
  // motion 컴포넌트는 인라인 ref 콜백을 다시 부르지 않으므로 effect에서 직접 맞춘다.
  useEffect(() => {
    if (panelRef.current) panelRef.current.inert = !isPanelOpen;
  }, [isPanelOpen]);

  // 패널 줄들: 펼칠 때는 위에서부터 차례로 10px 미끄러지며 나타나고, 접을 때는 한꺼번에 흐려진다.
  // 처음 그릴 때와 열린 채로 화면만 바뀔 때는 움직이지 않는다.
  useEffect(() => {
    const slot = slotElementRef.current;
    if (!slot || wasPanelOpen.current === isPanelOpen) return;
    wasPanelOpen.current = isPanelOpen;
    // 섹션은 제목·항목 한 줄씩, 그 밖의 덩어리(구분선·진행률 블록·채널 목록)는 통째로 한 줄로 친다.
    const rows = slot.querySelectorAll<HTMLElement>(":scope > section > *, :scope > :not(section)");
    if (rows.length === 0) return;
    // 차례를 기다리는 줄이 먼저 보였다 사라지지 않게, 시작 상태를 지금 바로 깔아 둔다.
    if (isPanelOpen) rows.forEach((row) => Object.assign(row.style, { opacity: "0", transform: "translateX(-10px)" }));
    const controls = isPanelOpen
      ? animate(
          rows,
          { opacity: [0, 1], x: [-10, 0] },
          { ...SIDEBAR_SPRING.row, delay: stagger(SIDEBAR_ROW_STAGGER.step, { startDelay: SIDEBAR_ROW_STAGGER.start }) }
        )
      : animate(rows, { opacity: 0, x: -10 }, SIDEBAR_SPRING.row);
    return () => controls.stop();
  }, [isPanelOpen]);

  return (
    <div className="sticky top-3 m-3 mr-0 flex h-[calc(100vh-1.5rem)] flex-shrink-0">
      <nav
        aria-label="주 메뉴"
        className="flex w-16 shrink-0 flex-col items-center gap-2 glass-dark glass-flat rounded-[22px] bg-rail px-2.5 py-3 shadow-rail"
      >
        <Tooltip label={`SquadDesk · ${APP_VERSION_LABEL}`}>
          <Link href="/" aria-label="SquadDesk 홈" className="flex h-11 w-11 items-center justify-center text-rail-fg">
            <BrandMark className="h-7 w-7" />
          </Link>
        </Tooltip>

        {currentUser && (
          <HydrationGate>
            <ProjectSwitcher />
          </HydrationGate>
        )}

        <span className="my-1 h-px w-7 shrink-0 bg-rail-active" />

        <RailNav pathname={pathname} bugBadge={bugBadge} />

        <div className="mt-auto flex flex-col items-center gap-2">
          {hasPanel && (
            <Tooltip label={isCollapsed ? "패널 펼치기" : "패널 접기"}>
              <button
                type="button"
                onClick={() => setIsCollapsed((prev) => !prev)}
                aria-label={isCollapsed ? "패널 펼치기" : "패널 접기"}
                aria-expanded={!isCollapsed}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-rail-icon transition-[color,transform] duration-150 hover:text-rail-fg active:scale-95"
              >
                {/* 화살표 하나가 접힘·펼침에 따라 뒤집힌다(← 접기, → 펼치기). */}
                <motion.span
                  className="flex"
                  initial={false}
                  animate={{ rotate: isCollapsed ? 180 : 0 }}
                  transition={SIDEBAR_SPRING.arrow}
                >
                  <ChevronsLeft className="h-5 w-5" />
                </motion.span>
              </button>
            </Tooltip>
          )}
          <ProfileButton currentUser={currentUser} />
        </div>
      </nav>

      <motion.aside
        // 너비·간격만 스프링으로 줄이고, 안쪽은 펼친 너비 그대로 둔 채 가린다 — 접고 펼 때
        // 글자가 좁은 폭에서 줄바꿈되며 비집고 들어오지 않는다.
        initial={false}
        animate={{
          width: isPanelOpen ? PANEL_WIDTH : 0,
          marginLeft: isPanelOpen ? PANEL_GAP : 0,
          opacity: isPanelOpen ? 1 : 0,
        }}
        transition={SIDEBAR_SPRING.width}
        aria-hidden={!isPanelOpen || undefined}
        ref={panelRef}
        className="glass glass-flat overflow-hidden rounded-3xl bg-surface-sidebar shadow-panel"
      >
        <div
          ref={setSlotElement}
          className="flex h-full flex-col gap-4 overflow-y-auto px-3.5 py-[18px]"
          style={{ width: PANEL_WIDTH }}
        />
      </motion.aside>
    </div>
  );
}

/** 레일의 화면 메뉴 — 마우스가 지나가는 메뉴만 다시 그리도록 호버 상태를 이 안에 둔다(사이드바 전체가 다시 그려지지 않게). */
function RailNav({ pathname, bugBadge }: { pathname: string; bugBadge: number | null }) {
  const railHover = useHoverTarget();
  return (
    <div className="flex flex-col items-center gap-2" {...railHover.listProps}>
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const isActive = isNavItemActive(href, pathname);
        const badge = href === "/bugs" ? bugBadge : null;
        const fullLabel = badge !== null ? `${label} · 미처리 ${badge}건` : label;
        return (
          <Tooltip key={href} label={fullLabel}>
            <Link
              href={href}
              {...railHover.itemProps(href)}
              aria-label={fullLabel}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-[color,transform] duration-150 active:scale-95 ${
                isActive ? "text-rail-fg" : "text-rail-icon hover:text-rail-fg"
              }`}
            >
              {/* 선택 배경은 하나뿐이라 화면을 옮기면 새 메뉴로 따라 미끄러진다. */}
              {isActive && <HoverHighlight layoutId="rail-highlight" className="rounded-xl bg-rail-active" />}
              {/* 마우스가 지나가는 메뉴 뒤로 옅은 배경이 미끄러지고, 아이콘은 살짝 커지며 기울었다 돌아온다. */}
              {railHover.hovered === href && !isActive && (
                <HoverHighlight layoutId="rail-hover" className="rounded-xl bg-rail-active opacity-60" />
              )}
              <motion.span
                className="relative flex"
                animate={railHover.hovered === href ? RAIL_ICON_HOVER.on : RAIL_ICON_HOVER.off}
                transition={DROPDOWN_SPRING.check}
              >
                <Icon className="h-5 w-5" />
              </motion.span>
              {badge !== null && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-red-400" />}
            </Link>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** 레일 맨 아래 내 아바타 — 누르면 옆으로 이름·역할, 화면 설정(글래스 효과), 로그아웃이 열린다. */
function ProfileButton({ currentUser }: { currentUser: CurrentUser | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const glass = useGlass();
  const liveBackdrop = useLiveBackdropSetting();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const displayName = currentUser?.assignee.name ?? "게스트";
  const displayRole = currentUser?.isGuest ? "게스트 체험 중" : (currentUser?.assignee.role ?? "로그인하지 않음");

  async function handleLogout() {
    clearPersistedStores();
    await logout();
  }

  return (
    <>
      <Tooltip label={`내 프로필 · ${displayName}`}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((value) => !value)}
          aria-label={`내 프로필 (${displayName})`}
          aria-expanded={isOpen}
          className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-medium transition-transform duration-150 active:scale-95 ${getAvatarColor(
            displayName
          )}`}
        >
          {displayName.slice(0, 1)}
        </button>
      </Tooltip>

      <AnchoredPopover
        open={isOpen}
        onClose={() => setIsOpen(false)}
        anchorRef={triggerRef}
        placement="right"
        align="end"
        widthClassName="w-56"
      >
        <div className="flex items-center gap-2.5">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-medium ${getAvatarColor(
              displayName
            )}`}
          >
            {displayName.slice(0, 1)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-zinc-100">{displayName}</span>
            <span className="block truncate text-xs text-zinc-500">{displayRole}</span>
          </span>
        </div>
        {/* 반투명·흐림 효과가 눈에 거슬리거나 기기가 느린 사람은 끌 수 있다 — 끄면 불투명한 패널이 된다. */}
        <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-surface-hover">
          <Sparkles className="h-4 w-4 text-zinc-500" />
          <span className="flex-1">글래스 효과</span>
          <Switch size="sm" checked={glass.isEnabled} onChange={glass.change} label="글래스 효과" />
        </label>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-surface-hover">
          <Sunset className="h-4 w-4 text-zinc-500" />
          <span className="flex-1">시간대 배경</span>
          <Switch size="sm" checked={liveBackdrop.isEnabled} onChange={liveBackdrop.change} label="시간대 배경" />
        </label>
        {currentUser && (
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-surface-hover hover:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            로그아웃
          </button>
        )}
      </AnchoredPopover>
    </>
  );
}
