import { Suspense } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { NoProjectBanner } from "@/components/layout/no-project-banner";
import { TopBar } from "@/components/layout/top-bar";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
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
      {/* overflow-x-clip: 패널을 접을 때 본문이 잠깐 오른쪽으로 밀려 있어도 가로 스크롤이 생기지 않게(sticky는 그대로 둔다). */}
      <div className="flex min-h-screen overflow-x-clip">
        <Sidebar currentUser={currentUser} />
        {/* 메인 콘텐츠도 사이드바처럼 바탕 위에 떠 있는 둥근 글래스 패널이다. */}
        {/* 휴대폰은 여백을 줄이고, 아래는 하단 탭 바(MobileTabBar) 자리만큼 비운다. */}
        <main
          id="app-main"
          className="glass glass-flat m-2 mb-[calc(5rem+env(safe-area-inset-bottom))] min-w-0 flex-1 rounded-[22px] md:m-3 md:rounded-3xl"
        >
          <div className="mx-auto max-w-7xl px-4 pb-6 pt-3 md:px-6 md:pb-8 md:pt-5 lg:px-10">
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
      {/* 모달이 열려 뒤 화면이 물러날 때도 화면 아래에 붙어 있도록 DepthContainer 바깥에 둔다. */}
      <MobileTabBar />
    </CurrentUserProvider>
  );
}
