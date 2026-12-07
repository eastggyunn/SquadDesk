"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { HoverHighlight } from "@/components/ui/hover-highlight";
import { useMobileNavStore } from "@/lib/store/mobile-nav-store";
import { NAV_ITEMS, isNavItemActive } from "./nav-items";

/** 휴대폰에서 엄지로 바로 가는 화면 — 나머지 화면과 지금 화면의 하위 항목은 「메뉴」 서랍에 있다. */
const TAB_LABELS = { "/dashboard": "대시보드", "/kanban": "칸반", "/bugs": "버그", "/chat": "채팅" } as const;
const TABS = NAV_ITEMS.filter((item) => item.href in TAB_LABELS).map((item) => ({
  ...item,
  shortLabel: TAB_LABELS[item.href as keyof typeof TAB_LABELS],
}));

const tabClass =
  "relative flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[10px] font-medium transition-[color,transform] duration-150 active:scale-95";

/**
 * 휴대폰 하단 탭 바 — 데스크톱 레일과 같은 어두운 유리. DepthContainer 바깥에 두어 모달이 열려 뒤 화면이 물러날 때도
 * 화면 아래에 붙어 있다(transform이 걸린 조상 안의 fixed는 그 조상 기준이 된다). md 이상에서는 그리지 않는다.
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
      className="glass-dark fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-40 flex items-center gap-1 rounded-[22px] bg-rail p-1.5 shadow-rail md:hidden"
    >
      {TABS.map(({ href, label, shortLabel, icon: Icon }) => {
        const isActive = !isDrawerOpen && isNavItemActive(href, pathname);
        const badge = href === "/bugs" ? bugBadge : null;
        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? "page" : undefined}
            aria-label={badge !== null ? `${label} · 미처리 ${badge}건` : label}
            className={`${tabClass} ${isActive ? "text-rail-fg" : "text-rail-icon"}`}
          >
            {isActive && <HoverHighlight layoutId="tab-highlight" className="rounded-2xl bg-rail-active" />}
            <span className="relative flex">
              <Icon className="h-5 w-5" />
              {badge !== null && <span className="absolute -right-1 -top-0.5 h-1.5 w-1.5 rounded-full bg-red-400" />}
            </span>
            <span className="relative max-w-full truncate">{shortLabel}</span>
          </Link>
        );
      })}
      <button
        type="button"
        onClick={() => openDrawer(true)}
        aria-label="메뉴 열기"
        aria-expanded={isDrawerOpen}
        className={`${tabClass} ${isMenuActive ? "text-rail-fg" : "text-rail-icon"}`}
      >
        {isMenuActive && <HoverHighlight layoutId="tab-highlight" className="rounded-2xl bg-rail-active" />}
        <Menu className="relative h-5 w-5" />
        <span className="relative">메뉴</span>
      </button>
    </nav>
  );
}

