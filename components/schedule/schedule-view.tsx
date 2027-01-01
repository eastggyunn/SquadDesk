"use client";


import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useWorkEditor } from "@/lib/hooks/use-work-editor";
import { Plus } from "lucide-react";
import { useIsMobile } from "@/lib/hooks/use-is-mobile";
import type { Task } from "@/lib/types";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useWorkDomainsStore } from "@/lib/store/work-domains-store";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useSupabaseTasks } from "@/lib/supabase/hooks/use-supabase-tasks";
import { useSupabaseWorkDomains } from "@/lib/supabase/hooks/use-supabase-work-domains";
import { useProjectMembersWithStatus } from "@/lib/supabase/hooks/use-project-members";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useTaskFormActions } from "@/lib/hooks/use-task-form-actions";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { TaskFormDrawer, type TaskFormValues } from "@/components/kanban/task-form-drawer";
import { DomainPanel, useDomainFilter } from "@/components/domains/domain-panel";
import { TaskListPanel } from "./task-list-panel";
import { GanttChart } from "./gantt-chart";
import { ViewModeControls } from "./view-mode-controls";
import { SprintFilter, type SprintFilterMode } from "./sprint-filter";
import { buildScheduleGroups, getRunningSprintKeys } from "./schedule-groups";
import { getDateX, VIEW_MODE_UNIT_WIDTH, getRowLayout, getTimelineRange, type ScheduleRow, type ViewMode } from "./gantt-utils";
import { useSprints } from "@/lib/hooks/use-sprints";
import { isDatedSprint } from "@/lib/sprint-utils";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { primaryButton, segmentedGroup, segmentedItem } from "@/components/ui/button-styles";
import { PageHeader } from "@/components/layout/page-header";

interface FormState {
  mode: "create" | "edit";
  task?: Task;
}

export function ScheduleView() {
  const hasMounted = useHasMounted();
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const { activeProject } = useActiveProject();
  const activeProjectId = supabaseMode ? (activeProject?.id ?? null) : null;

  // 두 데이터 소스 모두 항상 호출한다(Hooks 규칙) — 실제로 화면에 쓰이는 쪽만 아래에서 고른다.
  const mockTasks = useTasksStore((state) => state.tasks);
  const mockAddTask = useTasksStore((state) => state.addTask);
  const mockUpdateTask = useTasksStore((state) => state.updateTask);
  const mockDeleteTask = useTasksStore((state) => state.deleteTask);

  const supabaseTasks = useSupabaseTasks(activeProjectId, currentUser.id);
  const supabaseDomains = useSupabaseWorkDomains(activeProjectId);
  const { members: projectMembers, error: membersError } = useProjectMembersWithStatus(activeProjectId);

  const tasks = supabaseMode ? supabaseTasks.tasks : mockTasks;
  const mockDomains = useWorkDomainsStore((state) => state.domains);
  const domains = supabaseMode ? supabaseDomains.domains : mockDomains;
  // 패널에서 고른 직군의 작업만 간트에 그린다. 타임라인 범위는 전체 작업 기준이라 직군을 바꿔도 날짜 축이 흔들리지 않는다.
  const domainFilter = useDomainFilter(tasks, domains);
  const visibleTasks = domainFilter.visibleTasks;

  const [viewMode, setViewMode] = useState<ViewMode>("month");
  const { discardDialog, formState, setFormState, submit, isDeleteConfirmOpen, setIsDeleteConfirmOpen, deleting, deleteError } = useWorkEditor<FormState>();
  const scrollRef = useRef<HTMLDivElement>(null);

  const { sprints } = useSprints(activeProjectId);
  const datedSprints = useMemo(() => sprints.filter(isDatedSprint), [sprints]);

  // 날짜가 하나도 없는 작업은 소속 스프린트 기간으로 그린다 — 스프린트에 넣어 둔 작업이 로드맵에서 사라지지 않게.
  const rows = useMemo<ScheduleRow[]>(() => {
    const sprintById = new Map(datedSprints.map((sprint) => [sprint.id, sprint]));
    return visibleTasks.map((task) => {
      const sprint = task.sprintId ? sprintById.get(task.sprintId) : undefined;
      if (task.startDate || task.dueDate || !sprint) {
        return { task, startDate: task.startDate, endDate: task.dueDate, inferred: false };
      }
      return { task, startDate: sprint.startDate, endDate: sprint.endDate, inferred: true };
    });
  }, [visibleTasks, datedSprints]);

  // 스프린트별 묶음. 기본은 진행 중 스프린트만 펼치고, 직접 접고 펴면 그 뒤로는 사용자의 선택을 따른다.
  const groups = useMemo(() => buildScheduleGroups(sprints, rows), [sprints, rows]);
  const runningKeys = useMemo(() => getRunningSprintKeys(sprints), [sprints]);
  const [filterMode, setFilterMode] = useState<SprintFilterMode>("all");
  const [pickedKeys, setPickedKeys] = useState<Set<string>>(() => new Set());
  const [expandedOverride, setExpandedOverride] = useState<Set<string> | null>(null);
  const expandedKeys = useMemo(
    () => expandedOverride ?? (runningKeys.size > 0 ? runningKeys : new Set(groups.map((group) => group.key))),
    [expandedOverride, runningKeys, groups]
  );
  const visibleGroups = useMemo(() => {
    if (filterMode === "all") return groups;
    const keys = filterMode === "running" ? runningKeys : pickedKeys;
    return groups.filter((group) => keys.has(group.key));
  }, [filterMode, groups, runningKeys, pickedKeys]);

  function toggleGroup(key: string) {
    const next = new Set(expandedKeys);
    if (!next.delete(key)) next.add(key);
    setExpandedOverride(next);
  }

  function changeFilterMode(mode: SprintFilterMode) {
    // 직접 고르기를 처음 열면 지금 보이는 스프린트(없으면 전부)를 골라 둔 채로 시작한다.
    if (mode === "custom" && pickedKeys.size === 0) {
      setPickedKeys(new Set((visibleGroups.length > 0 ? visibleGroups : groups).map((group) => group.key)));
    }
    setFilterMode(mode);
  }

  function togglePicked(key: string) {
    setPickedKeys((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const [center, setCenter] = useState(() => new Date());
  const range = useMemo(() => getTimelineRange(center), [center]);
  const periods = useMemo(() => {
    const months = new Set<string>();
    const add = (value?: string | null) => { if (value) months.add(value.slice(0, 7)); };
    rows.forEach(row => { add(row.startDate); add(row.endDate); });
    datedSprints.forEach(sprint => { add(sprint.startDate); add(sprint.endDate); });
    return [...months].sort();
  }, [rows, datedSprints]);
  const selectedMonth = center.getFullYear() + "-" + String(center.getMonth() + 1).padStart(2, "0");
  const barlessTaskIds = useMemo(
    () => new Set(rows.filter((row) => !getRowLayout(row, viewMode, range)).map((row) => row.task.id)),
    [rows, viewMode, range]
  );
  // 실데이터 모드에선 첫 렌더 때 아직 로딩 중이라 스크롤 영역이 없다 — 영역이 생긴 시점에 오늘로 맞춘다.
  const isMobile = useIsMobile();
  const [mobileChart, setMobileChart] = useState(false);
  const listMode = isMobile && !mobileChart;
  const isGanttVisible = !listMode && !(supabaseMode && supabaseTasks.isLoading) && visibleGroups.length > 0;

  useLayoutEffect(() => {
    const container = scrollRef.current;
    const taskList = container?.firstElementChild;
    if (!hasMounted || !isGanttVisible || !container || !taskList) return;
    // 날짜 열의 중앙을 고정 작업 목록을 제외한 실제 화면 중앙에 맞춘다.
    const unit = VIEW_MODE_UNIT_WIDTH[viewMode];
    const column = Math.floor(getDateX(center, viewMode, range) / unit);
    let previousWidth = 0;
    const align = () => {
      const width = container.clientWidth - taskList.clientWidth;
      if (width === previousWidth) return;
      previousWidth = width;
      container.scrollLeft = Math.max(0, (column + 0.5) * unit - width / 2);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(container);
    observer.observe(taskList);
    return () => observer.disconnect();
  }, [hasMounted, viewMode, isGanttVisible, center, range]);

  const handleSelectTask = useCallback((task: Task) => setFormState({ mode: "edit", task }), []);

  const { handleFormSubmit, handleDeleteConfirmed } = useTaskFormActions({
    supabaseMode,
    formState,
    supabaseSaveTask: supabaseTasks.saveTask,
    supabaseDeleteTask: supabaseTasks.deleteTask,
    mockAddTask,
    mockUpdateTask,
    mockDeleteTask,
  });

  const header = (
    <PageHeader compact
      title="일정 관리"
      description="작업 기간을 로드맵 형태로 한눈에 확인하세요"
      action={(!supabaseMode || activeProjectId) && (
        <>
          {isMobile && (
            <div role="group" aria-label="일정 표시 방식" className={segmentedGroup}>
              <SegmentedIndicator value={mobileChart} />
              {["목록", "로드맵"].map((label, index) => (
                <button type="button" key={label} aria-label={label + " 보기"} aria-pressed={mobileChart === Boolean(index)}
                  onClick={() => setMobileChart(Boolean(index))}
                  className={`relative ${segmentedItem} border-transparent text-zinc-500 aria-pressed:text-zinc-100`}>
                  <span className="relative">{label}</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => setFormState({ mode: "create" })} className={primaryButton}>
            <Plus className="h-4 w-4" />
            새 작업 추가
          </button>
        </>
      )}
    />
  );

  if (!hasMounted) return header;

  if (supabaseMode && !activeProjectId) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-10 text-center text-sm text-zinc-500">
          소속된 프로젝트가 없습니다. 프로젝트에 참여한 뒤 다시 확인해주세요.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="md:mb-2">{header}</div>
      {membersError && <p role="alert" className="text-sm text-rose-400">{membersError}</p>}
      {supabaseMode && supabaseTasks.error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          {supabaseTasks.error}
        </p>
      )}

      <div className="flex flex-wrap items-start justify-between gap-2">
        <SprintFilter
          mode={filterMode}
          onChangeMode={changeFilterMode}
          groups={groups}
          pickedKeys={pickedKeys}
          onTogglePicked={togglePicked}
        />
        {!listMode && <ViewModeControls
          months={periods}
          selectedMonth={selectedMonth}
          onChangeMonth={month => setCenter(new Date(month + "-01T00:00:00"))}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          onToday={() => setCenter(new Date())}
        />}
      </div>

      {supabaseMode && supabaseTasks.isLoading ? (
        <div className="flex h-40 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/70 text-sm text-zinc-500">
          작업을 불러오는 중입니다...
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="flex h-40 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/70 text-sm text-zinc-500">
          {tasks.length === 0 ? "등록된 작업이 없습니다." : "이 직군에는 작업이 없습니다."}
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="flex h-40 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/70 text-sm text-zinc-500">
          {filterMode === "running" ? "진행 중인 스프린트가 없습니다." : "보여 줄 스프린트를 골라 주세요."}
        </div>
      ) : listMode ? (
        <div className="space-y-4">
          {visibleGroups.map(({ key, sprint, rows }) => (
            <section key={key} className="rounded-xl border border-zinc-800 bg-zinc-900/60">
              <button type="button" aria-expanded={expandedKeys.has(key)} onClick={() => toggleGroup(key)}
                className="w-full p-3 text-left text-sm font-semibold">
                {expandedKeys.has(key) ? "▾" : "▸"} {sprint?.name ?? "스프린트 없음"} · {rows.length}건
              </button>
              {expandedKeys.has(key) && rows.map(({ task, startDate, endDate, inferred }) => (
                <button type="button" key={task.id} onClick={() => handleSelectTask(task)}
                  className="block w-full break-words border-t border-zinc-800 p-3 text-left text-sm">
                  {task.title}
                  <span className="mt-1 block text-xs text-zinc-400">
                    {task.assignee.name} · {startDate || endDate ? (startDate ?? "미정") + " ~ " + (endDate ?? "미정") : "기간 미정"}
                    {inferred && " (스프린트 기준)"}
                  </span>
                </button>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <div
          ref={scrollRef}
          // 휴대폰은 테두리 없이 화면 폭을 다 써서 막대 쪽에 한 칸이라도 더 남긴다.
          className="flex max-h-[70vh] overflow-auto overscroll-x-contain rounded-xl border border-zinc-800 bg-zinc-900/70 max-md:-mx-4 max-md:max-h-[calc(100dvh-12rem)] max-md:rounded-none max-md:border-x-0"
        >
          <TaskListPanel
            groups={visibleGroups}
            expandedKeys={expandedKeys}
            onToggleGroup={toggleGroup}
            onSelectTask={handleSelectTask}
            barlessTaskIds={barlessTaskIds}
          />
          <GanttChart
            groups={visibleGroups}
            expandedKeys={expandedKeys}
            viewMode={viewMode}
            range={range}
            onSelectTask={handleSelectTask}
          />
        </div>
      )}

      <DomainPanel
        domains={domains}
        tasksByDomain={domainFilter.tasksByDomain}
        unclassifiedTasks={domainFilter.unclassifiedTasks}
        totalTasks={tasks}
        selection={domainFilter.selection}
        onSelect={domainFilter.setSelection}
      />

      <TaskFormDrawer
        open={formState !== null}
        mode={formState?.mode ?? "create"}
        task={formState?.task}
        // 직군을 골라 보고 있으면 새 작업도 그 직군으로 시작한다.
        defaultDomainId={domainFilter.selectedDomain?.id}
        projectMembers={supabaseMode ? projectMembers : undefined}
        domains={supabaseMode ? supabaseDomains.domains : undefined}
        projectId={supabaseMode ? activeProjectId : undefined}
        onClose={() => setFormState(null)}
        onSubmit={(values) => submit(() => handleFormSubmit(values))}
        onRequestDelete={formState?.mode === "edit" ? () => setIsDeleteConfirmOpen(true) : undefined}
      />

      <DeleteConfirmModal {...discardDialog} />
      <DeleteConfirmModal
        open={isDeleteConfirmOpen}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isConfirming={deleting}
        error={deleteError}
        onConfirm={() => void submit(handleDeleteConfirmed, true)}
      />
    </div>
  );
}
