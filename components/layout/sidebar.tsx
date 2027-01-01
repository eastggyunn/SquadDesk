"use client";

import { useCurrentUser } from "@/components/providers/current-user-provider";
import { GuestExit } from "@/components/auth/guest-exit";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { recoverySnapshot, subscribeRecovery } from "@/lib/recovery/store";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Inbox, LogOut, UserRound, X } from "lucide-react";
import { DROPDOWN_SPRING, PANEL_CSS_EASE, PANEL_MS, PANEL_ROW_MS, motionActive, RAIL_ICON_HOVER, SIDEBAR_ROW_STAGGER } from "@/lib/motion";
import { useFullMotion } from "@/lib/hooks/use-glass";
import { HoverHighlight, useHoverTarget } from "@/components/ui/hover-highlight";
import type { CurrentUser } from "@/lib/supabase/current-user";
import { logout } from "@/lib/supabase/auth-actions";
import { leaveSession, prepareLogout } from "@/lib/supabase/session-boundary";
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
import { useIsMobile } from "@/lib/hooks/use-is-mobile";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { useMobileNavStore } from "@/lib/store/mobile-nav-store";
import { useFocusScope } from "@/lib/hooks/use-focus-scope";

const APP_VERSION_LABEL = "v0.1.0 · Dev Build";
const PANEL_WIDTH = 240;
const PANEL_GAP = 14;
const NARROW_SCREEN_MAX = 1099;

// 로컬 데모의 webpack은 메뉴를 처음 열 때마다 컴파일한다. 첫 화면을 그린 뒤
// 한 번에 한 경로만 준비한다. 실서비스에는 이 요청을 보내지 않는다.
function useDemoWarmup() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_DEMO_MODE !== "1") return;
    const controller = new AbortController();
    const { signal } = controller;
    const queue = new Set<string>(["/kanban", "/docs", ...NAV_ITEMS.map(item => item.href)]).values();
    let timer: number;
    let idleAfter = 0;
    const defer = () => { idleAfter = performance.now() + 1400; };
    async function warmNext() {
      if (signal.aborted) return;
      const delay = idleAfter - performance.now();
      if (delay > 0) {
        timer = window.setTimeout(warmNext, delay);
        return;
      }
      const href = queue.next().value;
      if (!href) return;
      if (href !== window.location.pathname) {
        try {
          await fetch(href, { method: "HEAD", priority: "low", signal });
        } catch {
          return; // 서버 재시작·연결 종료 시 실제 메뉴를 열 때 다시 요청한다.
        }
      }
      if (!signal.aborted) timer = window.setTimeout(warmNext, 150);
    }
    timer = window.setTimeout(warmNext, 450);
    window.addEventListener("pointerdown", defer, true);
    window.addEventListener("keydown", defer, true);
    return () => {
      window.removeEventListener("pointerdown", defer, true);
      window.removeEventListener("keydown", defer, true);
      clearTimeout(timer);
      controller.abort();
    };
  }, []);
}

function PendingNavigation() {
  const { pending } = useLinkStatus();
  return pending ? <span role="status" aria-label="화면 여는 중"
    className="sr-only" /> : null;
}

/**
 * 왼쪽 내비게이션.
 * - 글래스 레일: 마크 · 프로젝트 전환 · 화면 메뉴 · 내 프로필. 앱 어디서나 같다.
 * - 글래스 패널: 지금 화면의 하위 항목(채널·스프린트·버그 상태 등). 화면이 <ContextPanel>로
 *   채울 때만 열리고, 대시보드·멤버처럼 하위 항목이 없는 화면에서는 접혀 사라진다.
 * - 휴대폰(md 아래)에서는 둘 다 왼쪽 서랍에 담긴다(globals.css의 [data-nav-drawer]). 하단 탭 바의 「메뉴」로 열고,
 *   화면을 옮기거나 패널 항목을 고르면 닫힌다. 서랍 안 패널은 접기 없이 늘 펼쳐 둔다.
 */
export function Sidebar({ currentUser, operator }: { currentUser: CurrentUser | null; operator:boolean }) {
  const pathname = usePathname();
  const { slotRef, hasPanel, isCollapsed, setIsCollapsed } = useContextPanelHost();
  const openBugCount = useOpenBugCount();
  const hasMounted = useHasMounted();
  const bugBadge = hasMounted && openBugCount > 0 ? openBugCount : null;
  const isMobile = useIsMobile();
  const isDrawerOpen = useMobileNavStore((state) => state.isDrawerOpen);
  const setDrawerOpen = useMobileNavStore((state) => state.setDrawerOpen);
  const isPanelOpen = hasPanel && (isMobile || !isCollapsed);
  const drawerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelWindowRef = useRef<HTMLDivElement>(null);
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
  const interruptedX = useRef(0);
  // 출발 장면을 붙잡아 둔 인라인 스타일을 푸는 함수 — 애니메이션이 실제로 돌기 시작하거나 다음 전환이 시작될 때 부른다.
  const releaseHold = useRef(() => {});
  // 접기 버튼으로 바뀐 것인지(화면 이동이 아니라) — 패널 줄 시차 등장은 이때만 한다.
  const previousCollapsed = useRef(isCollapsed);
  // 처음 그릴 때(새로고침 직후 패널 등록·좁은 화면에서 접힌 채로 시작)는 움직이지 않는다.
  const canAnimate = useRef(false);

  // 좁은 화면(노트북 분할 등)에서는 패널이 본문을 너무 눌러 접힌 채로 시작한다 — 상단 버튼으로 펼칠 수 있다.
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
  // 미끄러지고(FLIP), 패널은 그 아래에 가만히 있다가 본문이 덮는 만큼만 잘려 보인다 — 본문 판이 반투명(글래스)이라
  // 패널이 본문 너머로 비치면 잔상처럼 보인다. 접기 버튼이든 화면 이동이든 같다.
  // 출발 장면은 인라인 스타일로 붙잡아 두고, 새 화면이 실제로 그려진 다음 프레임에 애니메이션을 만들어 돌린 뒤 실제로 돌기
  // 시작하면(ready) 붙잡은 스타일을 푼다. 그리기 전에 시간이 흐르면 앞부분이 통째로 건너뛰어져 뚝 튀고, Safari는 만들자마자
  // 멈춘 애니메이션을 첫 그림에 바로 입히지 않아 도착 자리가 한 프레임 보였다가 출발 자리로 튀었다(그래서 인라인으로 잡는다).
  useLayoutEffect(() => {
    const byUser = previousCollapsed.current !== isCollapsed;
    previousCollapsed.current = isCollapsed;
    if (wasPanelOpen.current === isPanelOpen) {
      interruptedX.current = 0;
      return;
    }
    wasPanelOpen.current = isPanelOpen;
    const main = document.getElementById("app-main");
    const panel = panelRef.current;
    const panelWindow = panelWindowRef.current;
    // 휴대폰 서랍 안에서는 본문이 패널 옆에 있지 않으므로 미끄러지지 않는다.
    if (!main || !panel || !panelWindow || !canAnimate.current || isMobile || !fullMotion) {
      interruptedX.current = 0;
      return;
    }

    // 움직이는 도중에 다시 바뀌면 지금 보이는 자리(붙잡아 둔 스타일이든 도는 애니메이션이든)에서 이어 간다.
    const mainFrom = (PANEL_WIDTH + PANEL_GAP) * (isPanelOpen ? -1 : 1) + interruptedX.current;
    interruptedX.current = 0;

    const slideFrom = `translateX(${mainFrom}px)`;
    // 펼칠 때 본문 판은 좁아진 채로 왼쪽에서 출발한다 — 판을 그대로 옮기면 오른쪽 모서리가 화면 가운데를 쓸고 지나가므로,
    // 그동안 판의 겉모습(globals.css의 #app-main::after·::before)을 오른쪽 끝 기준으로 늘려
    // 왼쪽 끝은 본문과 함께 움직이고 오른쪽 끝은 화면에 붙어 있게 한다. 본문 이동량 x = mainFrom·(1-p)이므로
    // 조각은 -x만큼 되돌리고 (w - x)/w배로 늘린다 — 둘 다 같은 진행률에 비례해 한 쌍의 키프레임으로 맞아떨어진다.
    const shellFrom = mainFrom < 0 ? `translateX(${-mainFrom}px) scaleX(${1 - mainFrom / main.offsetWidth})` : null;
    const panelFrom = { transform: `translateX(${-mainFrom}px)`, opacity: isPanelOpen ? "0" : "1" };
    const rowFrom = { opacity: "0", transform: "translateY(-4px)" };

    // 접기 버튼으로 펼칠 때만 패널 줄들이 위에서부터 차례로 10px 미끄러지며 나타난다(화면 이동 때는 새 화면 페이드인과
    // 겹치지 않게 뺀다). 「애니메이션 줄이기」를 켜면 건너뛴다.
    const slot = slotElementRef.current;
    const rows =
      byUser && isPanelOpen && fullMotion && slot
        ? Array.from(slot.querySelectorAll<HTMLElement>(":scope > * > section > *, :scope > * > :not(section)"))
        : [];

    const held: [HTMLElement, string[]][] = [];
    const hold = (element: HTMLElement, styles: Record<string, string>) => {
      for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value);
      held.push([element, Object.keys(styles)]);
    };
    hold(main, shellFrom ? { transform: slideFrom, "--panel-shell-from": shellFrom } : { transform: slideFrom });
    hold(panelWindow, { transform: slideFrom });
    hold(panel, panelFrom);
    rows.forEach((row) => hold(row, rowFrom));
    let released = false;
    releaseHold.current = () => {
      if (released) return;
      released = true;
      held.forEach(([element, names]) => names.forEach((name) => element.style.removeProperty(name)));
    };

    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!motionActive()) { releaseHold.current(); return; }
        const timing = { duration: PANEL_MS, easing: PANEL_CSS_EASE };
        const slide = [{ transform: slideFrom }, { transform: "translateX(0px)" }];
        const mainSlide = main.animate(slide, timing);
        // 패널을 덮는 본문 왼쪽 끝 = 패널 자리의 잘림 경계(clip-path) — 자리를 본문과 똑같이 옮기고 패널은 거꾸로 옮겨 제자리에
        // 둔다. 셋 다 transform이라 합성 스레드에서 한 몸으로 움직인다(잘림을 매 프레임 바꾸면 메인 스레드가 바쁠 때 어긋났다).
        // 곡선 끝자락이 길어서 덮이기만 하면 패널 왼쪽 가장자리가 레일 옆에 얇은 띠로 한참 남으므로 남은 조각은 흐려지게 한다
        // (덮인 부분은 잘려 있어 흐려져도 본문 너머로 비치지 않는다). offset은 easing을 거친 진행도다.
        slides.current = [
          mainSlide,
          panelWindow.animate(slide, timing),
          panel.animate(
            isPanelOpen
              ? [{ offset: 0, ...panelFrom }, { offset: 0.35, opacity: 1 }, { offset: 1, transform: "translateX(0px)", opacity: 1 }]
              : [{ offset: 0, ...panelFrom }, { offset: 0.8, opacity: 0 }, { offset: 1, transform: "translateX(0px)", opacity: 0 }],
            timing
          ),
        ];
        if (shellFrom) {
          const shell = [{ transform: shellFrom }, { transform: "translateX(0px) scaleX(1)" }];
          for (const pseudoElement of ["::after", "::before"]) {
            slides.current.push(main.animate(shell, { ...timing, pseudoElement }));
          }
        }
        const rowSlides = rows.map((row, index) =>
          row.animate([rowFrom, { opacity: 1, transform: "none" }], {
            duration: PANEL_ROW_MS,
            easing: "cubic-bezier(.2, .72, .25, 1)",
            delay: (SIDEBAR_ROW_STAGGER.start + index * SIDEBAR_ROW_STAGGER.step) * 1000,
            fill: "backwards",
          })
        );
        slides.current.push(...rowSlides);
        const release = releaseHold.current;
        Promise.all(slides.current.map((animation) => animation.ready)).then(release, release);
      });
    });
    return () => {
      interruptedX.current = new DOMMatrix(getComputedStyle(main).transform).m41;
      cancelAnimationFrame(frame);
      slides.current.forEach(slide => slide.cancel());
      slides.current = [];
      releaseHold.current();
    };
  }, [isPanelOpen, isCollapsed, isMobile, fullMotion]);

  useEffect(() => setDrawerOpen(false), [pathname, isMobile, setDrawerOpen]);
  useFocusScope(drawerRef, isMobile && isDrawerOpen, "drawer");

  // 서랍 안에서 링크(같은 화면 포함)나 패널 항목을 누르면 그 화면을 볼 수 있게 닫는다. 패널 항목은 화면이 포털로 넣어
  // React 트리에서는 서랍 밖이라 onClickCapture로는 받지 못한다 — 실제 DOM에서 듣는다.
  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer || !isMobile) return;
    const closeOnPick = (event: MouseEvent) => {
      if ((event.target as Element).closest("a[href], [data-panel-item]")) setDrawerOpen(false);
    };
    drawer.addEventListener("click", closeOnPick, true);
    return () => drawer.removeEventListener("click", closeOnPick, true);
  }, [isMobile, setDrawerOpen]);

  // 하단 탭 바의 버그 뱃지도 이 개수를 쓴다.
  const setBugBadge = useMobileNavStore((state) => state.setBugBadge);
  useEffect(() => setBugBadge(bugBadge), [bugBadge, setBugBadge]);

  return (
    <>
    {/* 휴대폰 서랍 뒤 어둠막 — 누르면 닫힌다. */}
    <div
      aria-hidden="true"
      onClick={() => setDrawerOpen(false)}
      className={`fixed inset-0 z-[47] bg-black/50 transition-opacity md:hidden ${
        isDrawerOpen ? "duration-200 ease-out" : "pointer-events-none opacity-0 duration-[120ms] ease-out"
      }`}
    />
    {isDrawerOpen && <DrawerEscape onClose={() => setDrawerOpen(false)} />}
    <div
      ref={drawerRef}
        data-nav-drawer
        data-has-panel={hasPanel || undefined}
        role={isMobile ? "dialog" : undefined}
        aria-modal={isMobile && isDrawerOpen || undefined}
        aria-label={isMobile ? "프로젝트 메뉴" : undefined}
        inert={isMobile && !isDrawerOpen}
      data-open={isDrawerOpen || undefined}
      className="sticky top-3 m-3 mr-0 flex h-[calc(100vh-1.5rem)] flex-shrink-0"
    >
      <nav
        aria-label="주 메뉴"
        className="glass glass-flat flex w-16 shrink-0 flex-col items-center gap-2 rounded-[22px] bg-surface-panel px-2.5 py-3 shadow-rail"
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

        <span data-rail-divider className="my-1 h-px w-7 shrink-0 bg-rail-active" />

        <RailNav pathname={pathname} bugBadge={bugBadge} />

        <div data-rail-footer className="mt-auto flex flex-col items-center gap-2">
          <SettingsButton isSignedIn={Boolean(currentUser)} />
          <ProfileButton currentUser={currentUser} operator={operator} />
          <button type="button" onClick={() => setDrawerOpen(false)} aria-label="메뉴 닫기"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-rail-fg md:hidden">
            <X className="h-5 w-5" />
          </button>
        </div>
      </nav>

      {/* 자리(너비)는 바로 바뀌고, 패널은 그 자리에 떠 있다 — 접을 때는 본문이 미끄러져 와 패널을 덮고,
          펼칠 때는 본문이 비켜나며 패널이 드러난다. 자리의 오른쪽 잘림 경계는 본문 왼쪽 끝(본문 바깥 여백 12px)에 둔다.
          왼쪽·위·아래는 패널 그림자와, 본문 이동만큼 옮겨진 자리 안에서 제자리에 있는 패널이 잘리지 않게 넉넉히 연다. */}
      <div
        ref={panelWindowRef}
        data-panel-window
        className="relative shrink-0"
        style={{
          width: isPanelOpen ? PANEL_WIDTH + PANEL_GAP : 0,
          clipPath: `inset(-${PANEL_SHADOW_REACH}px -${MAIN_MARGIN}px -${PANEL_SHADOW_REACH}px -${PANEL_WIDTH + PANEL_GAP + PANEL_SHADOW_REACH}px)`,
        }}
      >
        <aside
          id="context-panel"
          aria-hidden={!isPanelOpen || undefined}
          ref={panelRef}
          // 투명도는 인라인 대신 클래스로 둔다 — 전환 중에 sidebar가 인라인 opacity를 잠깐 붙잡았다 지운다.
          className={`glass glass-flat absolute inset-y-0 overflow-hidden rounded-3xl bg-surface-sidebar shadow-panel ${
            isPanelOpen ? "" : "pointer-events-none opacity-0"
          }`}
          style={{ left: PANEL_GAP, width: PANEL_WIDTH }}
        >
          <div ref={setSlotElement} className="flex h-full flex-col gap-4 overflow-y-auto px-3.5 py-[18px]" />
        </aside>
      </div>
    </div>
    </>
  );
}

/** 휴대폰 서랍이 열려 있는 동안만 Esc 스택에 올린다(위에 뜬 팝오버·모달이 먼저 받는다). */
function DrawerEscape({ onClose }: { onClose: () => void }) {
  useEscapeKey(onClose);
  return null;
}

/** 레일의 화면 메뉴 — 마우스가 지나가는 메뉴만 다시 그리도록 호버 상태를 이 안에 둔다(사이드바 전체가 다시 그려지지 않게). */
function RailNav({ pathname, bugBadge }: { pathname: string; bugBadge: number | null }) {
  useDemoWarmup();
  const railHover = useHoverTarget();
  const { isEnabled: fullMotion } = useFullMotion();
  return (
    // 휴대폰 서랍에서는 이름이 붙은 3열 격자가 된다(globals.css의 [data-rail-nav]) — 아이콘만으로는 어느 화면인지 알기 어렵다.
    <div data-rail-nav className="flex flex-col items-center gap-2" {...railHover.listProps}>
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const isActive = isNavItemActive(href, pathname);
        const badge = href === "/bugs" ? bugBadge : null;
        const fullLabel = badge !== null ? `${label} · 미처리 ${badge}건` : label;
        return (
          <Tooltip key={href} label={fullLabel}>
            <Link
              href={href}
              prefetch={railHover.hovered === href && !isActive ? true : null}
              {...railHover.itemProps(href)}
              aria-label={fullLabel}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-[color,transform] duration-150 motion-control-press max-md:h-16 max-md:w-full max-md:flex-col max-md:gap-1 ${
                isActive ? "text-rail-fg" : "text-rail-icon hover:text-rail-fg"
              }`}
            >
              {/* 지금 화면의 메뉴와 마우스가 올라간 메뉴 뒤 배경. */}
              {isActive && <HoverHighlight layoutId="rail-highlight" className="rounded-xl bg-rail-active" />}
              <PendingNavigation />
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
              <span className="relative text-[11px] font-medium md:hidden">{label}</span>
              {badge !== null && (
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-red-400 max-md:right-[calc(50%-0.875rem)] max-md:top-3" />
              )}
            </Link>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** 레일 맨 아래 내 아바타 — 누르면 옆으로 프로필 카드(사진·이름·직군·상태 메시지)와 로그아웃이 열린다. */
function ProfileButton({ currentUser, operator }: { currentUser: CurrentUser | null; operator:boolean }) {
  const count = useSyncExternalStore(subscribeRecovery, () => recoverySnapshot().length, () => 0);
  const [warn, setWarn] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const displayName = currentUser?.assignee.name ?? "게스트";
  const profile = useCurrentUser().profile;
  const roleLabels = profile?.jobRoles.map((role) => JOB_ROLE_LABELS[role]) ?? [];
  const displayRole = currentUser?.isGuest
    ? "게스트 체험 중"
    : roleLabels.length > 0
      ? roleLabels.join(" · ")
      : (currentUser?.assignee.role ?? "로그인하지 않음");

  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    if (signingOut) return;
    const finish = prepareLogout();
    setSigningOut(true);
    setLogoutError(null);
    try {
      const result = await logout();
      if (result.error) setLogoutError(result.error);
      else leaveSession("/login", true);
    } catch {
      setLogoutError("로그아웃 결과를 확인하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      finish();
      setWarn(false);
      setSigningOut(false);
    }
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
          className="relative rounded-full ring-2 ring-rail-active transition-transform duration-150 motion-control-press"
        >
          <UserAvatar name={displayName} avatarUrl={profile?.avatarUrl} className="h-10 w-10 text-sm" />
          {/* 지금 앱을 쓰고 있다는 표시 — 채팅 채널 정보의 접속 점과 같은 색. */}
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-[var(--surface-popover)]" />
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
              className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-[transform,background-color] duration-150 hover:bg-zinc-800 motion-control-press"
            >
              <UserRound className="h-3.5 w-3.5" />
              프로필 편집
            </Link>
          )}
        </div>
        {operator && <Link href="/operations" onClick={() => setIsOpen(false)}
          className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-200 hover:bg-surface-hover">
          서비스 운영 상태
        </Link>}
        <Link href="/recovery" onClick={() => setIsOpen(false)}
          className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-200 hover:bg-surface-hover">
          <Inbox className="h-4 w-4" />저장 복구함
          <span className="ml-auto rounded-md bg-zinc-800 px-2 py-0.5 text-xs tabular-nums">{count}</span>
        </Link>
        {currentUser && (
          <button
            type="button"
            disabled={signingOut}
            onClick={() => count ? setWarn(true) : void handleLogout()}
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-surface-hover hover:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            {signingOut ? "로그아웃 중…" : "로그아웃"}
          </button>
        )}
        {currentUser?.isGuest && <GuestExit />}
        {logoutError && <p role="alert" className="px-2 text-xs text-red-400">{logoutError}</p>}
      </AnchoredPopover>
      <DeleteConfirmModal open={warn} description={"복구 대기 " + count + "건을 버리고 로그아웃할까요?"}
        helperText="이 탭에서 아직 저장하지 못한 내용과 파일 정보가 삭제됩니다."
        confirmLabel="버리고 로그아웃" isConfirming={signingOut}
        onCancel={() => setWarn(false)} onConfirm={() => void handleLogout()} />
    </>
  );
}

/** 패널 그림자가 퍼지는 범위(px) — 패널 자리를 잘라 낼 때 위·아래·왼쪽 그림자까지 잘리지 않게 이만큼 넓게 둔다(--panel-shadow 0 24px 60px). */
const PANEL_SHADOW_REACH = 96;
/** 본문 판(#app-main, m-3)의 바깥 여백 — 패널 자리 오른쪽 끝에서 이만큼 가면 본문 왼쪽 끝이다. */
const MAIN_MARGIN = 12;
