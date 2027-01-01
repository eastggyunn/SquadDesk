"use client";

import { useState } from "react";
import { segmentedGroup } from "@/components/ui/button-styles";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { PersonalWork } from "@/components/dashboard/personal-work";

import { HydrationGate } from "@/components/ui/hydration-gate";
import { PageHeader } from "@/components/layout/page-header";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useDashboardData } from "@/lib/supabase/hooks/use-dashboard-data";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useBugsStore } from "@/lib/store/bugs-store";
import { ProjectHealthWidget } from "@/components/dashboard/project-health-widget";
import { MyTasksWidget } from "@/components/dashboard/my-tasks-widget";
import { CriticalBugsWidget } from "@/components/dashboard/critical-bugs-widget";
import { RecentActivityWidget } from "@/components/dashboard/recent-activity-widget";
import { SyncedAssetsWidget } from "@/components/dashboard/synced-assets-widget";
import { LatestBuildsWidget } from "@/components/dashboard/latest-builds-widget";
import { computeTaskCompletion, isMyOpenTask, isOpenCriticalBug } from "@/lib/dashboard-metrics";
import { PRIORITY_ORDER } from "@/components/kanban/priority-badge";
import { SEVERITY_ORDER } from "@/components/bugs/severity-badge";

/** 활성 프로젝트가 있으면 프로젝트 이름을, 없으면(로컬 데모 등) 툴 이름을 제목으로 쓴다. */
function DashboardTitle() {
  const supabaseMode = isSupabaseConfigured();
  const { activeProject } = useActiveProject();
  return <>{(supabaseMode ? activeProject?.name : null) ?? "SquadDesk"} 대시보드</>;
}

/**
 * 활성 프로젝트가 없으면(Supabase 모드) AppLayout의 NoProjectBanner가 이미
 * 안내하므로, 여기서는 위젯을 아예 렌더링하지 않는다 — 위젯마다 같은
 * "소속된 프로젝트가 없습니다" 문구를 반복하지 않기 위해서다.
 */
function DashboardBody({ personal }: { personal: boolean }) {
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const { activeProject } = useActiveProject();
  const activeProjectId = supabaseMode ? (activeProject?.id ?? null) : null;

  const mockTasks = useTasksStore((state) => state.tasks);
  const mockBugs = useBugsStore((state) => state.bugs);
  const dashboard = useDashboardData(personal ? null : activeProjectId, currentUser.id);

  const myMockTasks = mockTasks.filter((task) => isMyOpenTask(task, currentUser.assignee.name, currentUser.id))
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
  const criticalMockBugs = mockBugs.filter(isOpenCriticalBug).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const tasks = supabaseMode ? dashboard.snapshot?.tasks ?? [] : myMockTasks.slice(0, 4);
  const bugs = supabaseMode ? dashboard.snapshot?.bugs ?? [] : criticalMockBugs.slice(0, 8);
  const metrics = supabaseMode ? dashboard.snapshot?.metrics : {
    ...computeTaskCompletion(mockTasks),
    myOpenTasks: myMockTasks.length,
    openCriticalBugs: criticalMockBugs.length,
  };
  const isLoading = supabaseMode && dashboard.isLoading;
  const dataError = supabaseMode ? dashboard.error : null;

  if (supabaseMode && !activeProjectId) return null;
  if (personal) return <PersonalWork key={activeProjectId + ":" + currentUser.id} project={activeProjectId}
    user={currentUser.id} demo={supabaseMode ? undefined : {
      tasks: myMockTasks,
      bugs: mockBugs.filter(bug => (bug.assigneeId === "me" || bug.reporter.name === currentUser.assignee.name) && !["Resolved", "Closed"].includes(bug.status)).map(bug => ({ ...bug, reporterId: bug.reporter.name === currentUser.assignee.name ? "me" : undefined })),
    }} />;

  return (
    <>
      <ProjectHealthWidget
        metrics={metrics}
        isLoading={isLoading}
        error={dataError}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <MyTasksWidget
          tasks={tasks}
          isLoading={isLoading}
          error={dataError}
        />
        <CriticalBugsWidget bugs={bugs} isLoading={isLoading} error={dataError} />
        <RecentActivityWidget
          supabaseMode={supabaseMode}
          activity={dashboard.snapshot?.activity ?? []}
          isLoading={isLoading}
          error={dataError}
        />
      </div>

      {/* GitHub 빌드 연동은 실제 Supabase 모드에서만 — 저장소가 없으면 위젯이 스스로 숨는다. */}
      {activeProjectId && <LatestBuildsWidget projectId={activeProjectId} />}

      <SyncedAssetsWidget />
    </>
  );
}

export default function HomePage() {
  const [personal, setPersonal] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader compact
        title={
          <HydrationGate>
            <DashboardTitle />
          </HydrationGate>
        }
        description={personal ? "마감일별 작업과 미해결 버그" : "팀 프로젝트 현황을 한눈에 확인하세요"}
        action={<div role="group" aria-label="대시보드 보기" className={segmentedGroup}>
          <SegmentedIndicator value={personal} />
          {["팀 현황", "내 업무"].map((label, i) => (
            <button key={label} type="button" aria-pressed={personal === Boolean(i)} onClick={() => setPersonal(Boolean(i))}
              className="motion-segment relative whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-zinc-400 transition-[color,transform] hover:text-zinc-200 aria-pressed:text-zinc-50">
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>}
      />

      <HydrationGate>
        <DashboardBody personal={personal} />
      </HydrationGate>
    </div>
  );
}
