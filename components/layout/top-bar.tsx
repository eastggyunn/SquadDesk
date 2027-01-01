"use client";

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useProjectMembers } from "@/lib/supabase/hooks/use-project-members";
import { useTasksStore } from "@/lib/store/tasks-store";
import { getAvatarColor } from "@/lib/avatar-color";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";
import { NAV_ITEMS, isNavItemActive } from "./nav-items";
import { NotificationBell } from "./notification-bell";
import { PanelToggle } from "./context-panel";
import { CommandSearch } from "./command-search";
import { useCurrentUser } from "@/components/providers/current-user-provider";

/** 레일 메뉴에 없는 화면의 경로 표시. */
const EXTRA_PAGE_LABELS: Record<string, string> = {
  "/": "워크스페이스 홈",
  "/settings": "프로젝트 설정",
  "/profile": "내 프로필",
  "/recovery": "저장 복구함",
};

const MAX_AVATARS = 5;

/** 화면 맨 위 줄 — 왼쪽은 "프로젝트 / 현재 화면", 오른쪽은 검색·알림·프로젝트 멤버 아바타 묶음. */
export function TopBar() {
  const pathname = usePathname();
  const supabaseMode = isSupabaseConfigured();
  const { activeProject } = useActiveProject();
  const currentUser = useCurrentUser();
  const remoteMembers = useProjectMembers(supabaseMode ? activeProject?.id ?? null : null);
  const mockTasks = useTasksStore((state) => state.tasks);
  // 멤버 목록은 localStorage에 저장된 작업에서 오므로 마운트 뒤에만 그린다(서버 렌더와 어긋나지 않게).
  const hasMounted = useHasMounted();

  // 로컬 데모에는 멤버 테이블이 없으므로 작업 담당자들을 멤버로 본다.
  const memberNames = useMemo(
    () =>
      supabaseMode
        ? remoteMembers.map(({ id, name }) => ({ id, name }))
        : Array.from(new Set(mockTasks.map((task) => task.assignee.name))).map(name => ({ id: name, name })),
    [supabaseMode, remoteMembers, mockTasks]
  );

  const pageLabel =
    NAV_ITEMS.find((item) => isNavItemActive(item.href, pathname))?.label ?? EXTRA_PAGE_LABELS[pathname ?? ""];
  // 워크스페이스 홈은 특정 프로젝트 화면이 아니다 — 프로젝트 이름 대신 툴 이름을 둔다.
  const projectName =
    pathname === "/" || pathname === "/profile" || pathname === "/recovery" ? "SquadDesk" : ((supabaseMode ? activeProject?.name : null) ?? "SquadDesk 데모");
  const visible = hasMounted ? memberNames.slice(0, MAX_AVATARS) : [];
  const hiddenCount = hasMounted ? memberNames.length - visible.length : 0;

  return (
    // 휴대폰은 앱 상단 바처럼 화면 맨 위에 붙어 있다(노치만큼 내려 그리고, 스크롤해도 남는다). 바탕을 깔아 아래로 지나가는 내용을 가린다.
    <div className="sticky top-0 z-30 -mx-4 mb-3 flex h-[var(--topbar-h)] items-center justify-between gap-3 border-b border-surface-hairline bg-zinc-950 px-4 pt-[env(safe-area-inset-top)] md:static md:mx-0 md:mb-8 md:h-11 md:gap-4 md:bg-transparent md:px-0 md:pb-4 md:pt-0">
      <div className="flex min-w-0 items-center gap-3">
        <PanelToggle />
        <p className="min-w-0 truncate text-sm text-zinc-500">
          {/* 휴대폰은 좁아서 지금 화면 이름만 — 프로젝트 이름은 메뉴 서랍 맨 위 아이콘에 있다. */}
          <span className={pageLabel ? "max-md:hidden" : undefined}>{projectName}</span>
          {pageLabel && (
            <>
              <span className="mx-1.5 text-zinc-700 max-md:hidden">/</span>
              <span className="font-medium text-zinc-200 max-md:text-base max-md:font-semibold max-md:text-zinc-50">{pageLabel}</span>
            </>
          )}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2 md:gap-3">
        <CommandSearch />
        {supabaseMode && currentUser.id && <NotificationBell userId={currentUser.id} />}
        {visible.length > 0 && (
          <div className="flex shrink-0 items-center max-md:hidden" aria-label={`멤버 ${memberNames.length}명`}>
            {visible.map(({ id, name }) => (
              // 아바타 색이 반투명이라 겹친 부분이 비치지 않도록 불투명 바탕을 한 겹 깐다.
              <span key={id} title={name} className="-ml-1.5 rounded-full bg-zinc-900 ring-2 ring-zinc-900 first:ml-0">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(name)}`}
                >
                  {name.slice(0, 1)}
                </span>
              </span>
            ))}
            {hiddenCount > 0 && (
              <span className="-ml-1.5 flex h-7 min-w-7 items-center justify-center rounded-full bg-zinc-800 px-1.5 text-[11px] font-medium text-zinc-300 ring-2 ring-zinc-900">
                +{hiddenCount}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
