"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, type LucideIcon } from "lucide-react";
import { HoverHighlight } from "@/components/ui/hover-highlight";
import { useMobileNavStore } from "@/lib/store/mobile-nav-store";
import { NAV_ITEMS, isNavItemActive } from "./nav-items";

/** 휴대폰에서 엄지로 바로 가는 화면 — 나머지 화면과 지금 화면의 하위 항목은 「메뉴」 서랍에 있다. */
const TAB_LABELS = { "/dashboard": "대시보드", "/kanban": "칸반", "/bugs": "버그", "/chat": "채팅" } as const;
const TABS = NAV_ITEMS.filter((item) => item.href in TAB_LABELS).map((item) => ({
  ...item,
  shortLabel: TAB_LABELS[item.href as keyof typeof TAB_LABELS],
}));

const tabClass = (isActive: boolean) =>
  `flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium transition-[color,transform] duration-150 active:scale-95 ${
    isActive ? "text-zinc-50" : "text-zinc-500"
  }`;

/** 탭 안쪽 — 지금 자리는 아이콘 뒤 알약이고, 탭을 옮기면 미끄러져 간다. */
function TabContent({ isActive, icon: Icon, hasBadge = false, label }: {
  isActive: boolean;
  icon: LucideIcon;
  hasBadge?: boolean;
  label: string;
}) {
  return (
    <>
      <span className="relative flex h-7 w-12 items-center justify-center">
        {isActive && <HoverHighlight layoutId="tab-highlight" className="rounded-full bg-zinc-800" />}
        <Icon className="relative h-5 w-5" />
        {hasBadge && <span className="absolute right-3 top-0.5 h-1.5 w-1.5 rounded-full bg-red-400" />}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </>
  );
}

/**
 * 휴대폰 하단 탭 바 — 화면 아래에 붙어 있고(홈 표시줄만큼 띄운다), 본문과 같은 불투명 바탕이다. 떠 있는 유리 바는
 * 스크롤하는 내용 위에서 흐림을 매 프레임 다시 계산해 휴대폰을 무겁게 했다. DepthContainer 바깥에 둔다
 * (transform이 걸린 조상 안의 fixed는 그 조상 기준이 된다). md 이상에서는 그리지 않는다.
 */
export function MobileTabBar() {
  const pathname = usePathname();
  const openDrawer = useMobileNavStore((state) => state.setDrawerOpen);
  const isDrawerOpen = useMobileNavStore((state) => state.isDrawerOpen);
  const bugBadge = useMobileNavStore((state) => state.bugBadge);
  // 탭에 없는 화면에 있거나 서랍이 열려 있으면 「메뉴」가 지금 자리다.
  const isMenuActive = isDrawerOpen || !TABS.some((tab) => isNavItemActive(tab.href, pathname));

  return (
    <nav
      aria-label="빠른 이동"
      className="fixed inset-x-0 bottom-0 z-40 flex h-[var(--tabbar-h)] items-stretch border-t border-surface-hairline bg-zinc-950 px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {TABS.map(({ href, label, shortLabel, icon }) => {
        const isActive = !isDrawerOpen && isNavItemActive(href, pathname);
        const badge = href === "/bugs" ? bugBadge : null;
        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? "page" : undefined}
            aria-label={badge !== null ? `${label} · 미처리 ${badge}건` : label}
            className={tabClass(isActive)}
          >
            <TabContent isActive={isActive} icon={icon} hasBadge={badge !== null} label={shortLabel} />
          </Link>
        );
      })}
      <button
        type="button"
        onClick={() => openDrawer(true)}
        aria-label="메뉴 열기"
        aria-expanded={isDrawerOpen}
        className={tabClass(isMenuActive)}
      >
        <TabContent isActive={isMenuActive} icon={Menu} label="메뉴" />
      </button>
    </nav>
  );
}

