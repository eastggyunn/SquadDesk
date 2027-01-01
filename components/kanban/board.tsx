"use client";

import { useEffect, useMemo, useState } from "react";
import { useWorkEditor } from "@/lib/hooks/use-work-editor";
import { chatWorkDrafts, type ChatWorkDraft } from "@/lib/chat-work-draft";
import { useRouter, useSearchParams } from "next/navigation";
import { readyWork } from "@/lib/recovery/work";
import { getRecovery, type WorkEntry } from "@/lib/recovery/store";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { CalendarDays, Plus, UserRound } from "lucide-react";
import type { Sprint, Task, TaskPriority, TaskStatus } from "@/lib/types";
import { dueGroup } from "@/lib/work-dates";
import { todayString } from "@/lib/sprint-utils";
import { STATUS_LABELS, STATUS_ORDER } from "@/lib/task-status";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useWorkDomainsStore } from "@/lib/store/work-domains-store";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useSupabaseTasks } from "@/lib/supabase/hooks/use-supabase-tasks";
import { useSupabaseWorkDomains } from "@/lib/supabase/hooks/use-supabase-work-domains";
import { useProjectMembersWithStatus } from "@/lib/supabase/hooks/use-project-members";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useTaskFormActions } from "@/lib/hooks/use-task-form-actions";
import { HydrationGate } from "@/components/ui/hydration-gate";
import { TaskCard } from "./task-card";
import { StatusIcon } from "./status-icon";
import { PriorityFilter } from "./priority-filter";
import { PersonalFilters } from "@/components/ui/personal-filters";
import { Switch } from "@/components/ui/switch";
import { boardPresets, type BoardFilter } from "@/lib/personal-filters";
import { PRIORITY_ORDER } from "./priority-badge";
import { TaskFormDrawer, type TaskFormValues } from "./task-form-drawer";
import { ConfirmMoveModal } from "./confirm-move-modal";
import { DeleteConfirmModal } from "./delete-confirm-modal";
import { Select } from "@/components/ui/select";
import { primaryButton, toolbarSelect } from "@/components/ui/button-styles";
import { useSprints } from "@/lib/hooks/use-sprints";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";
import { useIsMobile } from "@/lib/hooks/use-is-mobile";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { describeSprintPhase, findCurrentSprint, formatSprintRange, getSprintPhase } from "@/lib/sprint-utils";
import { SprintManagerModal } from "./sprint-manager-modal";
import { SprintReport } from "./sprint-report";
import { SprintPanel } from "./sprint-panel";
import { PageHeader } from "@/components/layout/page-header";

interface FormState {
  recovery?: WorkEntry;
  source?: ChatWorkDraft;
  mode: "create" | "edit";
  task?: Task;
}

interface PendingMove {
  taskId: string;
  updatedAt?: string;
  toStatus: TaskStatus;
}

/** "스프린트 14 · 10월 1일 – 10월 14일 · 9일 남음" (기간 미정이면 "M3 · 기간 미정") */
function describeSprint(sprint: Sprint) {
  if (getSprintPhase(sprint) === "undated") return `${sprint.name} · 기간 미정`;
  return `${sprint.name} · ${formatSprintRange(sprint)} · ${describeSprintPhase(sprint)}`;
}

/** 드래그 중인 카드 id를 dataTransfer에 담는 형식. 다른 곳에서 끌어온 텍스트와 구분한다. */
const TASK_DRAG_TYPE = "application/x-squaddesk-task";

export function KanbanBoard({ deepLinkTaskId }: { deepLinkTaskId: string | null }) {
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const { activeProject } = useActiveProject();
  const activeProjectId = supabaseMode ? (activeProject?.id ?? null) : null;

  // 두 데이터 소스 모두 항상 호출한다(Hooks 규칙) — 실제로 화면에 쓰이는 쪽만 아래에서 고른다.
  const mockTasks = useTasksStore((state) => state.tasks);
  const mockAddTask = useTasksStore((state) => state.addTask);
  const mockUpdateTask = useTasksStore((state) => state.updateTask);
  const mockDeleteTask = useTasksStore((state) => state.deleteTask);
  const mockMoveTask = useTasksStore((state) => state.moveTask);

  const supabaseTasks = useSupabaseTasks(activeProjectId, currentUser.id);
  const supabaseDomains = useSupabaseWorkDomains(activeProjectId);
  const mockDomains = useWorkDomainsStore((state) => state.domains);
  const domains = supabaseMode ? supabaseDomains.domains : mockDomains;
  const domainLabels = useMemo(() => new Map(domains.map((domain) => [domain.id, domain.label])), [domains]);
  const { members: projectMembers, error: membersError } = useProjectMembersWithStatus(activeProjectId);

  const tasks = supabaseMode ? supabaseTasks.tasks : mockTasks;

  const sprintsApi = useSprints(activeProjectId);
  const { sprints } = sprintsApi;
  // 스프린트·오늘 날짜는 저장소와 시계에서 오므로 마운트 뒤에만 반영한다(서버 렌더와 어긋나지 않게).
  const hasMounted = useHasMounted();
  /** null이면 "지금 진행 중인 스프린트"를 자동으로 고른다. "all" = 전체 작업, "backlog" = 스프린트 없는 작업. */
  const [sprintSelection, setSprintSelection] = useState<string | null>(null);
  const [isSprintManagerOpen, setIsSprintManagerOpen] = useState(false);

  const knownSprintIds = useMemo(() => new Set(sprints.map((sprint) => sprint.id)), [sprints]);
  const currentSprint = hasMounted ? findCurrentSprint(sprints) : null;
  // 자동 선택은 곧 시작할 스프린트일 수도 있다 — 「진행 중」 표시는 오늘이 기간 안일 때만 붙인다.
  const runningSprintId = currentSprint && getSprintPhase(currentSprint) === "running" ? currentSprint.id : null;
  // 삭제된 조건이 전체 작업으로 넓어지지 않도록 선택값은 유지한다.
  const selection = sprintSelection === "current" ? runningSprintId ?? "missing"
    : sprintSelection ?? currentSprint?.id ?? "all";
  const selectedSprint = sprints.find((sprint) => sprint.id === selection) ?? null;

  const sprintTasks = useMemo(() => {
    if (selection === "all") return tasks;
    // 목록에 없는 스프린트를 가리키는 작업(방금 삭제된 스프린트 등)은 백로그로 본다.
    if (selection === "backlog") return tasks.filter((task) => !task.sprintId || !knownSprintIds.has(task.sprintId));
    return tasks.filter((task) => task.sprintId === selection);
  }, [tasks, selection, knownSprintIds]);
  const doneCount = sprintTasks.filter((task) => task.status === "Done").length;

  const [owner, setOwner] = useState("");
  const [unresolved, setUnresolved] = useState(false);
  const [deadline, setDeadline] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "ALL">("ALL");
  const { discardDialog, formState, setFormState, submit, isDeleteConfirmOpen, setIsDeleteConfirmOpen, deleting, deleteError } = useWorkEditor<FormState>();
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  /** 카드를 끌고 있는 동안 놓을 수 있는 칸(상태) — 칸을 강조하는 데 쓴다. */
  const [dropStatus, setDropStatus] = useState<TaskStatus | null>(null);
  // 휴대폰은 한 번에 한 칸만 — 위 상태 탭으로 고른다.
  const isMobile = useIsMobile();
  const [mobileStatus, setMobileStatus] = useState<TaskStatus>(STATUS_ORDER[0]);
  const isTasksLoading = supabaseMode && supabaseTasks.isLoading;

  // 알림(NotificationBell)에서 /kanban?task=<id>로 들어오면 그 작업 서랍을 연다. 작업이 목록에
  // 들어온 뒤에 한 번만 열고 주소에서 지운다 — 서랍을 닫은 뒤 새로고침해도 다시 열리지 않게.
  const router = useRouter();
  const recover = useSearchParams().get("recover");
  useEffect(() => {
    if (!recover || !activeProjectId) return;
    const item = readyWork.get(recover);
    if (item?.kind !== "task" || item.project !== activeProjectId || item.user !== currentUser.id || !getRecovery(recover)) return;
    const task: Task = { ...item.input, id: item.target ?? "", updatedAt: item.version,
      assignee: { name: "", role: "" } };
    if (setFormState({ mode: item.target ? "edit" : "create", task, recovery: item })) {
      readyWork.delete(recover);
      router.replace("/kanban", { scroll: false });
    }
  }, [recover, activeProjectId, currentUser, router, setFormState]);
  const fromChat = useSearchParams().get("fromChat");
  useEffect(() => {
    if (!fromChat || (supabaseMode && !activeProjectId)) return;
    const source = chatWorkDrafts.get(fromChat);
    if (source && source.projectId === activeProjectId) setFormState({ mode: "create", source });
    chatWorkDrafts.delete(fromChat);
    router.replace("/kanban", { scroll: false });
  }, [fromChat, activeProjectId, supabaseMode, router]);
  useEffect(() => {
    if (!deepLinkTaskId) return;
    const task = tasks.find((candidate) => candidate.id === deepLinkTaskId);
    if (!task) return;
    setMobileStatus(task.status);
    setSprintSelection(task.sprintId ?? "backlog"); // 그 작업이 속한 스프린트를 보여 카드가 화면에 있게 한다.
    setFormState({ mode: "edit", task });
    router.replace("/kanban", { scroll: false });
  }, [deepLinkTaskId, tasks, router]);

  const today = todayString();
  const ownerKey = (task: Task) => supabaseMode ? task.assigneeId ?? "none" : task.assignee.name;
  const owners = supabaseMode
    ? new Map(projectMembers.map(m => [m.id, projectMembers.some(other => other.name === m.name && m.id !== other.id)
      ? m.name + " · " + m.id.slice(-6) : m.name]))
    : new Map(tasks.map(task => [ownerKey(task), task.assignee.name]));
  const chosenOwner = owner === "me" ? (supabaseMode ? currentUser.id : currentUser.assignee.name) : owner;
  const visibleTasks = sprintTasks.filter(task =>
    (priorityFilter === "ALL" || task.priority === priorityFilter) &&
    (!owner || ownerKey(task) === chosenOwner) && (!unresolved || task.status !== "Done") &&
    (!deadline || (dueGroup(task.dueDate, today) === deadline && (deadline !== "late" || task.status !== "Done")))
  );

  const tasksByStatus = useMemo(() => {
    const groups = new Map<TaskStatus, Task[]>();
    for (const task of visibleTasks) {
      const existing = groups.get(task.status);
      if (existing) existing.push(task);
      else groups.set(task.status, [task]);
    }
    for (const list of groups.values()) {
      list.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
    }
    return groups;
  }, [visibleTasks]);

  function handleRequestMove(task: Task, direction: "prev" | "next") {
    const currentIndex = STATUS_ORDER.indexOf(task.status);
    const nextIndex = direction === "next" ? currentIndex + 1 : currentIndex - 1;
    const toStatus = STATUS_ORDER[nextIndex];
    if (!toStatus) return;

    setPendingMove({ taskId: task.id, updatedAt: task.updatedAt, toStatus });
  }

  function moveTask(taskId: string, toStatus: TaskStatus, updatedAt?: string) {
    if (supabaseMode) supabaseTasks.moveTask(taskId, toStatus, updatedAt);
    else mockMoveTask(taskId, toStatus);
  }

  function confirmMove() {
    if (!pendingMove) return;
    moveTask(pendingMove.taskId, pendingMove.toStatus, pendingMove.updatedAt);
    setPendingMove(null);
  }

  /** 카드를 다른 칸에 놓으면 확인 없이 바로 그 상태로 옮긴다 — 끌어 놓기 자체가 분명한 의도라서. */
  function handleDrop(status: TaskStatus, taskId: string) {
    // 카드가 다른 칸으로 옮겨 가며 다시 마운트되면 원래 카드의 dragend가 안 올 수 있어 여기서도 끈다.
    setDropStatus(null);
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (task && task.status !== status) moveTask(task.id, status, task.updatedAt);
  }

  const { handleFormSubmit, handleDeleteConfirmed } = useTaskFormActions({
    supabaseMode,
    formState,
    supabaseSaveTask: supabaseTasks.saveTask,
    supabaseDeleteTask: supabaseTasks.deleteTask,
    mockAddTask,
    mockUpdateTask,
    mockDeleteTask,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader compact
        title="칸반 보드"
        description={selectedSprint ? describeSprint(selectedSprint) : "진행 중인 작업을 상태별로 확인하세요"}
        action={
          <button
            onClick={() => setFormState({ mode: "create" })}
            disabled={supabaseMode && !activeProjectId}
            className={primaryButton}
          >
            <Plus className="h-4 w-4" />
            새 작업 추가
          </button>
        }
      />
    <HydrationGate>
      <div className="flex flex-col gap-4">
      {membersError && <p role="alert" className="text-sm text-rose-400">{membersError}</p>}
      {supabaseMode && supabaseTasks.error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          {supabaseTasks.error}
          <button type="button" className="ml-3 underline" onClick={() => void supabaseTasks.refetch()}>다시 조회</button>
        </p>
      )}

      <SprintPanel
        sprints={sprints}
        tasks={tasks}
        knownSprintIds={knownSprintIds}
        runningSprintId={runningSprintId}
        selection={selection}
        onSelect={setSprintSelection}
        selectedSprint={selectedSprint}
        doneCount={doneCount}
        totalCount={sprintTasks.length}
        showBuildsLink={supabaseMode}
        onManageSprints={() => setIsSprintManagerOpen(true)}
      />

      {isMobile && sprints.length > 0 && (
        <Select aria-label="스프린트 선택" value={selection} onChange={setSprintSelection}
          className={toolbarSelect}
          options={[
            { value: "all", label: "전체 작업" },
            { value: "backlog", label: "백로그" },
            ...sprints.map(sprint => ({ value: sprint.id, label: sprint.name })),
          ]}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <PriorityFilter value={priorityFilter} onChange={setPriorityFilter} />
        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:w-[308px]">
          <Select aria-label="담당자 필터" value={owner} onChange={setOwner}
            icon={<UserRound className="h-4 w-4" />} className={toolbarSelect}
            options={[
              { value: "", label: "모든 담당자" },
              { value: "me", label: "내 담당" },
              { value: "none", label: "미배정" },
              ...[...owners].map(([id, name]) => ({ value: id, label: name || "미배정" })),
            ]}
          />
          <Select aria-label="마감일 필터" value={deadline} onChange={setDeadline}
            icon={<CalendarDays className="h-4 w-4" />} className={toolbarSelect}
            options={[
              { value: "", label: "모든 마감일" }, { value: "late", label: "기한 지남" },
              { value: "today", label: "오늘 마감" }, { value: "upcoming", label: "예정" },
              { value: "none", label: "마감일 미정" },
            ]}
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-zinc-400">
          미완료만<Switch label="미완료만" size="sm" checked={unresolved} onChange={setUnresolved} />
        </label>
        <PersonalFilters<BoardFilter> screen="kanban" projectId={activeProjectId} owners={[...owners.keys()]}
          sprints={[...knownSprintIds]} presets={boardPresets}
          current={{ owner, unresolved, priority: priorityFilter, deadline,
            sprint: sprintSelection ?? (runningSprintId ? "current" : selection) }}
          apply={f => {setOwner(f.owner); setUnresolved(f.unresolved); setDeadline(f.deadline); setPriorityFilter(f.priority); setSprintSelection(f.sprint);}} />
        {sprintSelection === "current" && !runningSprintId && <span className="text-xs text-amber-400">현재 진행 중인 스프린트가 없어요.</span>}
        <button type="button" disabled={!owner && !deadline && !unresolved && priorityFilter === "ALL" && sprintSelection === null}
          className="whitespace-nowrap text-xs tabular-nums text-cyan-400 transition-colors disabled:text-zinc-500"
          onClick={() => { setOwner(""); setDeadline(""); setPriorityFilter("ALL"); setUnresolved(false); setSprintSelection(null); }}>
          {visibleTasks.length}건 · 필터 초기화
        </button>
      </div>

      {selectedSprint && <SprintReport key={selectedSprint.id} sprint={selectedSprint} tasks={sprintTasks} today={today} />}

      {/* 휴대폰 상태 탭 — 칸 네 개를 옆으로 넘기면 칸마다 잘려 보이고 이동 화살표가 이웃 칸과 겹쳤다.
          한 칸을 화면 폭 그대로 보여 주고, 칸마다 개수를 탭에 단다. 탭 줄은 상단 바 아래에 붙어 있다. */}
      {isMobile && (
        <div className="sticky top-[var(--topbar-h)] z-20 -mx-4 -my-2 bg-zinc-950 px-4 py-2">
          <div role="tablist" aria-label="작업 상태" className="relative grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 p-1">
            <SegmentedIndicator value={mobileStatus} />
            {STATUS_ORDER.map((status) => {
              const isSelected = status === mobileStatus;
              return (
                <button
                  key={status}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setMobileStatus(status)}
                  className={`relative flex min-h-10 flex-col items-center justify-center motion-segment rounded-lg text-xs font-medium transition-[color,transform] ${
                    isSelected ? "text-zinc-100" : "text-zinc-500"
                  }`}
                >
                  <span className="relative max-w-full truncate px-1">{STATUS_LABELS[status]}</span>
                  {/* 옮긴 카드는 이 화면에서 사라지므로, 옮겨 간 탭의 개수가 굴러 바뀌는 게 어디로 갔는지 알려 준다. */}
                  <AnimatedNumber value={tasksByStatus.get(status)?.length ?? 0} className="relative text-[11px] text-zinc-500" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <LayoutGroup>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STATUS_ORDER.map((status, index) => {
            if (isMobile && status !== mobileStatus) return null;
            const columnTasks = tasksByStatus.get(status) ?? [];
            const isDropTarget = dropStatus === status;

            return (
              <div
                key={status}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (dropStatus !== status) setDropStatus(status);
                }}
                onDragLeave={(event) => {
                  // 칸 안의 카드 사이를 지날 때가 아니라 칸 밖으로 나갈 때만 강조를 끈다.
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropStatus(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const taskId = event.dataTransfer.getData(TASK_DRAG_TYPE);
                  if (taskId) handleDrop(status, taskId);
                }}
                // 휴대폰은 탭을 바꾸면 칸이 새로 그려진다 — 목록이 뚝 바뀌지 않게 화면 전환과 같은 짧은 페이드로 나타난다.
                className={`flex min-w-0 flex-col gap-2 rounded-2xl transition-colors duration-150 md:max-h-[calc(100vh-240px)] ${isMobile ? "motion-tab-panel" : ""} ${
                  isDropTarget ? "bg-cyan-500/[0.06] ring-1 ring-inset ring-cyan-500/30" : ""
                }`}
              >
                <div className="flex items-center gap-2 px-1 py-1 max-md:hidden">
                  <StatusIcon status={status} />
                  <h2 className="text-sm font-medium text-zinc-200">{STATUS_LABELS[status]}</h2>
                  <span className="text-sm text-zinc-500">{columnTasks.length}</span>
                </div>

                {/* 좌우 여백은 카드 가장자리에 걸친 이동 버튼이 잘리지 않게 하기 위함이다. */}
                <motion.div layoutScroll
                  className="relative scrollbar-subtle -mx-3 flex min-h-0 flex-1 flex-col gap-2 px-3 pb-2 pt-0.5 [overflow-anchor:none] md:overflow-y-auto md:[scrollbar-gutter:stable]">
                  {/* 퇴장 중인 카드는 흐름에서 빠진다. flex gap은 남은 카드에만 즉시 적용된다. */}
                  {/* 보드에 들어올 때는 카드가 바로 보이고, 추가·이동·삭제될 때만 움직인다. */}
                  <AnimatePresence mode="popLayout" initial={false}>
                    {columnTasks.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        domainLabel={task.domainId ? domainLabels.get(task.domainId) : undefined}
                        isFirstColumn={index === 0}
                        isLastColumn={index === STATUS_ORDER.length - 1}
                        onEdit={(selectedTask) => setFormState({ mode: "edit", task: selectedTask })}
                        onRequestMove={handleRequestMove}
                        onDragStart={(event) => {
                          event.dataTransfer.setData(TASK_DRAG_TYPE, task.id);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDropStatus(null)}
                      />
                    ))}
                  </AnimatePresence>

                  {columnTasks.length === 0 && (
                    <p className="rounded-xl border border-dashed border-zinc-800 py-6 text-center text-xs text-zinc-600">
                      {isTasksLoading ? "불러오는 중..." : isDropTarget ? "여기에 놓기" : "작업 없음"}
                    </p>
                  )}
                </motion.div>
              </div>
            );
          })}
        </div>
      </LayoutGroup>

      <TaskFormDrawer
        open={formState !== null}
        mode={formState?.mode ?? "create"}
        task={formState?.task}
        recovery={formState?.recovery}
        source={formState?.source}
        projectMembers={supabaseMode ? projectMembers : undefined}
        domains={supabaseMode ? supabaseDomains.domains : undefined}
        projectId={supabaseMode ? activeProjectId : undefined}
        defaultSprintId={selectedSprint?.id}
        onClose={() => setFormState(null)}
        onSubmit={(values) => submit(() => handleFormSubmit(values))}
        onRequestDelete={formState?.mode === "edit" && !formState.recovery ? () => setIsDeleteConfirmOpen(true) : undefined}
      />

      <ConfirmMoveModal
        open={pendingMove !== null}
        targetLabel={pendingMove ? STATUS_LABELS[pendingMove.toStatus] : ""}
        onCancel={() => setPendingMove(null)}
        onConfirm={confirmMove}
      />

      <SprintManagerModal
        open={isSprintManagerOpen}
        sprints={sprints}
        error={sprintsApi.error}
        onClose={() => setIsSprintManagerOpen(false)}
        onCreate={async (input) => Boolean(await sprintsApi.addSprint(input))}
        onUpdate={sprintsApi.updateSprint}
        onDelete={sprintsApi.removeSprint}
        onShift={sprintsApi.shiftSprints}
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
    </HydrationGate>
    </div>
  );
}
