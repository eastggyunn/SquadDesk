"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { ChevronsLeft, LogOut, UserRound } from "lucide-react";
import { DROPDOWN_SPRING, PANEL_CSS_EASE, PANEL_MS, PANEL_ROW_MS, RAIL_ICON_HOVER, SIDEBAR_ROW_STAGGER, SIDEBAR_SPRING } from "@/lib/motion";
import { useFullMotion } from "@/lib/hooks/use-glass";
import { HoverHighlight, useHoverTarget } from "@/components/ui/hover-highlight";
import type { CurrentUser } from "@/lib/supabase/current-user";
import { logout } from "@/lib/supabase/auth-actions";
import { clearPersistedStores } from "@/lib/store/clear-persisted-stores";
import { HydrationGate } from "@/components/ui/hydration-gate";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { Tooltip } from "@/components/ui/tooltip";
import { JOB_ROLE_LABELS } from "@/lib/job-roles";
import { UserAvatar } from "@/components/profile/user-avatar";
import { ProjectSwitcher } from "./project-switcher";
import { SettingsButton } from "./settings-button";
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
  const { isEnabled: fullMotion } = useFullMotion();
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
  const slides = useRef<Animation[]>([]);
  // 접기 버튼으로 바뀐 것인지(화면 이동이 아니라) — 패널 줄 시차 등장은 이때만 한다.
  const toggledByUser = useRef(false);
  // 처음 그릴 때(새로고침 직후 패널 등록·좁은 화면에서 접힌 채로 시작)는 움직이지 않는다.
  const canAnimate = useRef(false);

  // 좁은 화면(노트북 분할 등)에서는 패널이 본문을 너무 눌러 접힌 채로 시작한다 — 레일 버튼으로 펼칠 수 있다.
  useEffect(() => {
    if (window.matchMedia(`(max-width: ${NARROW_SCREEN_MAX}px)`).matches) setIsCollapsed(true);
    const frame = requestAnimationFrame(() => {
      canAnimate.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // 가려진 패널은 inert로 포커스·클릭을 막는다. React 18은 inert 속성을 DOM에 쓰지 않고,
  // motion 컴포넌트는 인라인 ref 콜백을 다시 부르지 않으므로 effect에서 직접 맞춘다.
  useEffect(() => {
    if (panelRef.current) panelRef.current.inert = !isPanelOpen;
  }, [isPanelOpen]);

  // 패널 자리는 한 번에 열리고 닫힌다(본문 레이아웃은 한 번만 다시 잡는다). 본문은 원래 자리에서 새 자리로 transform만으로
  // 미끄러지고(FLIP), 패널은 그 아래에 가만히 있다가 본문이 덮는 만큼만 잘려 보인다(clip-path) — 본문 판이 반투명(글래스)이라
  // 패널을 흐리게 사라지게 하면 본문 너머로 패널 글자가 비쳐 잔상처럼 보였다. 접기 버튼이든 화면 이동이든 같다.
  // 애니메이션은 만들자마자 멈춰 첫 장면(이전 자리)에 붙잡아 두고, 새 화면이 실제로 그려진 다음 프레임부터 돌린다.
  // 그리기 전에 시간이 흐르면 새 화면을 그리는 동안 앞부분이 통째로 건너뛰어져 미끄러짐 대신 한 번 뚝 튄다.
  useLayoutEffect(() => {
    if (wasPanelOpen.current === isPanelOpen) return;
    wasPanelOpen.current = isPanelOpen;
    const byUser = toggledByUser.current;
    toggledByUser.current = false;
    const main = document.getElementById("app-main");
    const panel = panelRef.current;
    if (!main || !panel || !canAnimate.current) return;

    // 움직이는 도중에 다시 바뀌면 지금 보이는 자리에서 이어 간다.
    let mainFrom = (PANEL_WIDTH + PANEL_GAP) * (isPanelOpen ? -1 : 1);
    if (slides.current.some((slide) => slide.playState !== "finished")) {
      mainFrom += new DOMMatrix(getComputedStyle(main).transform).m41;
    }
    slides.current.forEach((slide) => slide.cancel());

    // 본문을 옮기기 전에(제자리에서) 재야 한다.
    const panelKeyframes = coverKeyframes(main, panel, mainFrom);
    const timing = { duration: PANEL_MS, easing: PANEL_CSS_EASE };
    slides.current = [
      main.animate([{ transform: `translateX(${mainFrom}px)` }, { transform: "none" }], timing),
      panel.animate(panelKeyframes, timing),
    ];
    slides.current.forEach((slide) => slide.pause());

    // 접기 버튼으로 펼칠 때만 패널 줄들이 위에서부터 차례로 10px 미끄러지며 나타난다(화면 이동 때는 새 화면 페이드인과
    // 겹치지 않게 뺀다). 「애니메이션 줄이기」를 켜면 건너뛴다. 합성 스레드에서 돌도록 WAAPI로 돌린다.
    const slot = slotElementRef.current;
    const rows =
      byUser && isPanelOpen && fullMotion && slot
        ? slot.querySelectorAll<HTMLElement>(":scope > * > section > *, :scope > * > :not(section)")
        : null;

    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        slides.current.forEach((slide) => slide.play());
        rows?.forEach((row, index) => {
          row.animate([{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], {
            duration: PANEL_ROW_MS,
            easing: PANEL_CSS_EASE,
            delay: (SIDEBAR_ROW_STAGGER.start + index * SIDEBAR_ROW_STAGGER.step) * 1000,
            fill: "backwards",
          });
        });
      });
    });
    return () => cancelAnimationFrame(frame);
    // fullMotion은 일부러 뺀다 — 열고 닫는 순간의 값만 쓴다.
  }, [isPanelOpen]);

  return (
    <div className="sticky top-3 m-3 mr-0 flex h-[calc(100vh-1.5rem)] flex-shrink-0">
      <nav
        aria-label="주 메뉴"
        className="flex w-16 shrink-0 flex-col items-center gap-2 glass-dark glass-flat rounded-[22px] bg-rail px-2.5 py-3 shadow-rail"
      >
        {/* 맨 위는 지금 프로젝트의 아이콘 — 누르면 워크스페이스 홈·설정·전환이 열린다. 로그인 전(데모)에는 툴 마크. */}
        {currentUser ? (
          <HydrationGate>
            <ProjectSwitcher />
          </HydrationGate>
        ) : (
          <Tooltip label={`SquadDesk · ${APP_VERSION_LABEL}`}>
            <Link href="/" aria-label="SquadDesk 홈" className="flex h-11 w-11 items-center justify-center text-rail-fg">
              <BrandMark className="h-7 w-7" />
            </Link>
          </Tooltip>
        )}

        <span className="my-1 h-px w-7 shrink-0 bg-rail-active" />

        <RailNav pathname={pathname} bugBadge={bugBadge} />

        <div className="mt-auto flex flex-col items-center gap-2">
          {hasPanel && (
            <Tooltip label={isCollapsed ? "패널 펼치기" : "패널 접기"}>
              <button
                type="button"
                onClick={() => {
                  toggledByUser.current = true;
                  setIsCollapsed((prev) => !prev);
                }}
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
          <SettingsButton isSignedIn={Boolean(currentUser)} />
          <ProfileButton currentUser={currentUser} />
        </div>
      </nav>

      {/* 자리(너비)는 바로 바뀌고, 패널은 그 자리에 떠 있다 — 접을 때는 본문이 미끄러져 와 패널을 덮고,
          펼칠 때는 본문이 비켜나며 패널이 드러난다(coverKeyframes). */}
      <div className="relative shrink-0" style={{ width: isPanelOpen ? PANEL_WIDTH + PANEL_GAP : 0 }}>
        <aside
          aria-hidden={!isPanelOpen || undefined}
          ref={panelRef}
          className={`glass glass-flat absolute inset-y-0 overflow-hidden rounded-3xl bg-surface-sidebar shadow-panel ${
            isPanelOpen ? "" : "pointer-events-none"
          }`}
          style={{
            left: PANEL_GAP,
            width: PANEL_WIDTH,
            opacity: isPanelOpen ? 1 : 0,
          }}
        >
          <div ref={setSlotElement} className="flex h-full flex-col gap-4 overflow-y-auto px-3.5 py-[18px]" />
        </aside>
      </div>
    </div>
  );
}

/** 레일의 화면 메뉴 — 마우스가 지나가는 메뉴만 다시 그리도록 호버 상태를 이 안에 둔다(사이드바 전체가 다시 그려지지 않게). */
function RailNav({ pathname, bugBadge }: { pathname: string; bugBadge: number | null }) {
  const railHover = useHoverTarget();
  const { isEnabled: fullMotion } = useFullMotion();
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
              {/* 지금 화면의 메뉴와 마우스가 올라간 메뉴 뒤 배경. */}
              {isActive && <HoverHighlight layoutId="rail-highlight" className="rounded-xl bg-rail-active" />}
              {railHover.hovered === href && !isActive && (
                <HoverHighlight layoutId="rail-hover" className="rounded-xl bg-rail-active opacity-60" />
              )}
              <motion.span
                className="relative flex"
                animate={fullMotion && railHover.hovered === href ? RAIL_ICON_HOVER.on : RAIL_ICON_HOVER.off}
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

/** 레일 맨 아래 내 아바타 — 누르면 옆으로 프로필 카드(사진·이름·직군·상태 메시지)와 로그아웃이 열린다. */
function ProfileButton({ currentUser }: { currentUser: CurrentUser | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const displayName = currentUser?.assignee.name ?? "게스트";
  const profile = currentUser?.profile;
  const roleLabels = profile?.jobRoles.map((role) => JOB_ROLE_LABELS[role]) ?? [];
  const displayRole = currentUser?.isGuest
    ? "게스트 체험 중"
    : roleLabels.length > 0
      ? roleLabels.join(" · ")
      : (currentUser?.assignee.role ?? "로그인하지 않음");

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
          className="relative rounded-full ring-2 ring-rail-active transition-transform duration-150 active:scale-95"
        >
          <UserAvatar name={displayName} avatarUrl={profile?.avatarUrl} className="h-10 w-10 text-sm" />
          {/* 지금 앱을 쓰고 있다는 표시 — 채팅 채널 정보의 접속 점과 같은 색. */}
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-rail" />
        </button>
      </Tooltip>

      <AnchoredPopover
        open={isOpen}
        onClose={() => setIsOpen(false)}
        anchorRef={triggerRef}
        placement="right"
        align="end"
        widthClassName="w-64"
      >
        <div className="flex flex-col items-center gap-2 rounded-xl bg-zinc-800/40 px-3 pb-3 pt-4 text-center">
          <UserAvatar name={displayName} avatarUrl={profile?.avatarUrl} className="h-14 w-14 text-lg" />
          <span className="min-w-0 max-w-full">
            <span className="block truncate text-sm font-semibold text-zinc-100">{displayName}</span>
            <span className="block truncate text-xs text-zinc-500">{displayRole}</span>
          </span>
          {profile?.statusMessage && (
            <p className="line-clamp-2 max-w-full break-words text-xs text-zinc-300">{profile.statusMessage}</p>
          )}
          {currentUser && (
            <Link
              href="/profile"
              onClick={() => setIsOpen(false)}
              className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-[transform,background-color] duration-150 hover:bg-zinc-800 active:scale-95"
            >
              <UserRound className="h-3.5 w-3.5" />
              프로필 편집
            </Link>
          )}
        </div>
        {currentUser && (
          <button
            type="button"
            onClick={handleLogout}
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-surface-hover hover:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            로그아웃
          </button>
        )}
      </AnchoredPopover>
    </>
  );
}

/** 패널 그림자가 퍼지는 범위(px) — 잘라 낼 때 위·아래·왼쪽 그림자까지 잘리지 않게 이만큼 넓게 둔다(--panel-shadow 0 24px 60px). */
const PANEL_SHADOW_REACH = 96;

/**
 * 본문이 from만큼 떨어진 자리에서 제자리로 미끄러지는 동안, 패널에서 본문 판에 가려진 만큼을 오른쪽부터 잘라 내는 키프레임.
 * 본문 왼쪽 끝은 진행도(p)에 따라 곧게 움직이므로 잘라 낼 폭도 p에 곧게 비례하고, 다 드러나거나 다 가려지는 지점만 꺾인다
 * (키프레임 offset은 easing을 거친 진행도라 본문과 같은 곡선으로 맞물린다). 끝나면 잘림을 풀고 원래 스타일로 돌아간다.
 */
function coverKeyframes(main: HTMLElement, panel: HTMLElement, mainFrom: number): Keyframe[] {
  const mainLeft = main.getBoundingClientRect().left;
  const { right: panelRight, width: panelWidth } = panel.getBoundingClientRect();
  // p일 때 본문 왼쪽 끝 = mainLeft + mainFrom * (1 - p). 가려진 폭 = panelRight - 그 값.
  const coveredAt = (progress: number) => panelRight - (mainLeft + mainFrom * (1 - progress));
  const clamp = (value: number) => Math.min(panelWidth, Math.max(-PANEL_SHADOW_REACH, value));
  const slope = coveredAt(1) - coveredAt(0);
  const breakpoints = [0, 1];
  if (slope !== 0) {
    for (const edge of [-PANEL_SHADOW_REACH, panelWidth]) {
      const progress = (edge - coveredAt(0)) / slope;
      if (progress > 0 && progress < 1) breakpoints.push(progress);
    }
  }
  const reach = `-${PANEL_SHADOW_REACH}px`;
  return breakpoints
    .sort((a, b) => a - b)
    .map((offset) => ({
      offset,
      opacity: 1,
      clipPath: `inset(${reach} ${clamp(coveredAt(offset))}px ${reach} ${reach} round 24px)`,
    }));
}
