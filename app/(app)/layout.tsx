import { Suspense } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { NoProjectBanner } from "@/components/layout/no-project-banner";
import { TopBar } from "@/components/layout/top-bar";
import { DepthContainer } from "@/components/layout/depth-container";
import { ContextPanelProvider } from "@/components/layout/context-panel";
import { UploadLeaveGuard } from "@/components/layout/upload-leave-guard";
import { LiveBackdrop } from "@/components/layout/live-backdrop";
import { ProjectFromUrl } from "@/components/layout/project-from-url";
import { CurrentUserProvider } from "@/components/providers/current-user-provider";
import { getCurrentUser } from "@/lib/supabase/current-user";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const currentUser = await getCurrentUser();

  return (
    <CurrentUserProvider value={currentUser}>
      <LiveBackdrop />
      <UploadLeaveGuard />
      <Suspense>
        <ProjectFromUrl />
      </Suspense>
      <DepthContainer>
      {/* 화면이 <ContextPanel>로 채우는 레일 옆 글래스 패널 — 사이드바와 본문이 함께 쓴다. */}
      <ContextPanelProvider>
      <div className="flex min-h-screen">
        <Sidebar currentUser={currentUser} />
        {/* 메인 콘텐츠도 사이드바처럼 바탕 위에 떠 있는 둥근 글래스 패널이다. */}
        <main className="glass glass-flat m-3 min-w-0 flex-1 rounded-3xl bg-surface-panel shadow-panel">
          <div className="mx-auto max-w-7xl px-6 pb-8 pt-5 lg:px-10">
            <TopBar />
            {/* 보관된 프로젝트만 남은 경우도 "활성 프로젝트 없음"이다 — 같은 배너 흐름을 쓴다. */}
            {currentUser && currentUser.projects.every((project) => project.isArchived) && (
              <NoProjectBanner
                hasArchivedProjects={currentUser.projects.length > 0}
                canRestoreArchived={currentUser.projects.some((project) => project.role === "owner")}
              />
            )}
            {children}
          </div>
        </main>
      </div>
      </ContextPanelProvider>
      </DepthContainer>
    </CurrentUserProvider>
  );
}
