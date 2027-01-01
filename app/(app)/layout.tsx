import { Suspense } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { NoProjectBanner } from "@/components/layout/no-project-banner";
import { TopBar } from "@/components/layout/top-bar";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { ContextPanelProvider } from "@/components/layout/context-panel";
import { UploadLeaveGuard } from "@/components/layout/upload-leave-guard";
import { LiveBackdrop } from "@/components/layout/live-backdrop";
import { ProjectFromUrl } from "@/components/layout/project-from-url";
import { ProjectContent } from "@/components/layout/project-content";
import { CurrentUserProvider } from "@/components/providers/current-user-provider";
import { WorkspaceError } from "@/components/layout/workspace-error";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { isOperator } from "@/lib/operations";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const currentUser = await getCurrentUser().catch((error: unknown) =>
    error instanceof Error && error.message === "session" ? "session" as const : "load" as const);
  if (typeof currentUser === "string") return <WorkspaceError expired={currentUser === "session"} />;

  return (
    <CurrentUserProvider value={currentUser}>
      <LiveBackdrop />
      <UploadLeaveGuard />
      <Suspense>
        <ProjectFromUrl />
      </Suspense>
      {/* 화면이 <ContextPanel>로 채우는 레일 옆 글래스 패널 — 사이드바와 본문이 함께 쓴다. */}
      <ContextPanelProvider>
      {/* overflow-x-clip: 패널을 접을 때 본문이 잠깐 오른쪽으로 밀려 있어도 가로 스크롤이 생기지 않게(sticky는 그대로 둔다). */}
      <div className="flex min-h-screen overflow-x-clip">
        <Sidebar currentUser={currentUser} operator={isOperator(currentUser)} />
        {/* 메인 콘텐츠도 사이드바처럼 바탕 위에 떠 있는 둥근 글래스 패널이다. */}
        {/* 휴대폰은 판 없이 화면 가장자리까지 채우고(globals.css), 아래는 하단 탭 바(MobileTabBar) 자리만큼 비운다. */}
        <main id="app-main" className="glass glass-flat min-w-0 flex-1 md:m-3 md:rounded-3xl">
          <div className="mx-auto max-w-7xl px-4 pb-[calc(var(--tabbar-h)+1rem)] md:px-6 md:pb-8 md:pt-5 lg:px-10">
            <TopBar />
            {/* 보관된 프로젝트만 남은 경우도 "활성 프로젝트 없음"이다 — 같은 배너 흐름을 쓴다. */}
            {currentUser && currentUser.projects.every((project) => project.isArchived) && (
              <NoProjectBanner
                hasArchivedProjects={currentUser.projects.length > 0}
                canRestoreArchived={currentUser.projects.some((project) => project.role === "owner")}
              />
            )}
            <ProjectContent>{children}</ProjectContent>
          </div>
        </main>
      </div>
      </ContextPanelProvider>
      <MobileTabBar />
    </CurrentUserProvider>
  );
}
