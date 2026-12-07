"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, LayoutGroup } from "framer-motion";
import { Plus } from "lucide-react";
import type { Sprint, Task, TaskPriority, TaskStatus } from "@/lib/types";
import { STATUS_LABELS, STATUS_ORDER } from "@/lib/task-status";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useWorkDomainsStore } from "@/lib/store/work-domains-store";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useSupabaseTasks } from "@/lib/supabase/hooks/use-supabase-tasks";
import { useSupabaseWorkDomains } from "@/lib/supabase/hooks/use-supabase-work-domains";
import { useProjectMembers } from "@/lib/supabase/hooks/use-project-members";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useTaskFormActions } from "@/lib/hooks/use-task-form-actions";
import { HydrationGate } from "@/components/ui/hydration-gate";
import { TaskCard } from "./task-card";
import { StatusIcon } from "./status-icon";
import { PriorityFilter } from "./priority-filter";
import { PRIORITY_ORDER } from "./priority-badge";
import { TaskFormDrawer, type TaskFormValues } from "./task-form-drawer";
import { ConfirmMoveModal } from "./confirm-move-modal";
import { DeleteConfirmModal } from "./delete-confirm-modal";
import { primaryButton } from "@/components/ui/button-styles";
import { useSprints } from "@/lib/hooks/use-sprints";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";
import { describeSprintPhase, findCurrentSprint, formatSprintRange, getSprintPhase } from "@/lib/sprint-utils";
import { SprintManagerModal } from "./sprint-manager-modal";
import { SprintPanel } from "./sprint-panel";
import { PageHeader } from "@/components/layout/page-header";

interface FormState {
  mode: "create" | "edit";
  task?: Task;
}

interface PendingMove {
  taskId: string;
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
  const projectMembers = useProjectMembers(activeProjectId);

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
  // 고른 스프린트가 삭제됐으면 자동 선택으로 돌아간다.
  const selection =
    sprintSelection && (sprintSelection === "all" || sprintSelection === "backlog" || knownSprintIds.has(sprintSelection))
      ? sprintSelection
      : currentSprint?.id ?? "all";
  const selectedSprint = sprints.find((sprint) => sprint.id === selection) ?? null;

  const sprintTasks = useMemo(() => {
    if (selection === "all") return tasks;
    // 목록에 없는 스프린트를 가리키는 작업(방금 삭제된 스프린트 등)은 백로그로 본다.
    if (selection === "backlog") return tasks.filter((task) => !task.sprintId || !knownSprintIds.has(task.sprintId));
    return tasks.filter((task) => task.sprintId === selection);
  }, [tasks, selection, knownSprintIds]);
  const doneCount = sprintTasks.filter((task) => task.status === "Done").length;

  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "ALL">("ALL");
  const [formState, setFormState] = useState<FormState | null>(null);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  /** 카드를 끌고 있는 동안 놓을 수 있는 칸(상태) — 칸을 강조하는 데 쓴다. */
  const [dropStatus, setDropStatus] = useState<TaskStatus | null>(null);
  const isTasksLoading = supabaseMode && supabaseTasks.isLoading;

  // 알림(NotificationBell)에서 /kanban?task=<id>로 들어오면 그 작업 서랍을 연다. 작업이 목록에
  // 들어온 뒤에 한 번만 열고 주소에서 지운다 — 서랍을 닫은 뒤 새로고침해도 다시 열리지 않게.
  const router = useRouter();
  useEffect(() => {
    if (!deepLinkTaskId) return;
    const task = tasks.find((candidate) => candidate.id === deepLinkTaskId);
    if (!task) return;
    setSprintSelection(task.sprintId ?? "backlog"); // 그 작업이 속한 스프린트를 보여 카드가 화면에 있게 한다.
    setFormState({ mode: "edit", task });
    router.replace("/kanban", { scroll: false });
  }, [deepLinkTaskId, tasks, router]);

  const visibleTasks =
    priorityFilter === "ALL" ? sprintTasks : sprintTasks.filter((task) => task.priority === priorityFilter);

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

    setPendingMove({ taskId: task.id, toStatus });
  }

  function moveTask(taskId: string, toStatus: TaskStatus) {
    if (supabaseMode) supabaseTasks.moveTask(taskId, toStatus);
    else mockMoveTask(taskId, toStatus);
  }

  function confirmMove() {
    if (!pendingMove) return;
    moveTask(pendingMove.taskId, pendingMove.toStatus);
    setPendingMove(null);
  }

  /** 카드를 다른 칸에 놓으면 확인 없이 바로 그 상태로 옮긴다 — 끌어 놓기 자체가 분명한 의도라서. */
  function handleDrop(status: TaskStatus, taskId: string) {
    // 카드가 다른 칸으로 옮겨 가며 다시 마운트되면 원래 카드의 dragend가 안 올 수 있어 여기서도 끈다.
    setDropStatus(null);
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (task && task.status !== status) moveTask(task.id, status);
  }

  const { handleFormSubmit, handleDeleteConfirmed } = useTaskFormActions({
    supabaseMode,
    formState,
    setFormState,
    setIsDeleteConfirmOpen,
    supabaseAddTask: supabaseTasks.addTask,
    supabaseUpdateTask: supabaseTasks.updateTask,
    supabaseDeleteTask: supabaseTasks.deleteTask,
    mockAddTask,
    mockUpdateTask,
    mockDeleteTask,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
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
      {supabaseMode && supabaseTasks.error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          {supabaseTasks.error}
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

      <PriorityFilter value={priorityFilter} onChange={setPriorityFilter} />

      <LayoutGroup>
        {/* 휴대폰은 칸을 옆으로 넘겨 본다(한 칸씩 걸리는 가로 스크롤) — 세로로 쌓으면 뒤 칸까지 한참 내려가야 했다. */}
        <div className="scrollbar-subtle -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 xl:grid-cols-4">
          {STATUS_ORDER.map((status, index) => {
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
                className={`flex w-[82%] shrink-0 snap-start flex-col gap-2 rounded-2xl transition-colors duration-150 md:max-h-[calc(100vh-240px)] md:w-auto md:min-w-0 ${
                  isDropTarget ? "bg-cyan-500/[0.06] ring-1 ring-inset ring-cyan-500/30" : ""
                }`}
              >
                <div className="flex items-center gap-2 px-1 py-1">
                  <StatusIcon status={status} />
                  <h2 className="text-sm font-medium text-zinc-200">{STATUS_LABELS[status]}</h2>
                  <span className="text-sm text-zinc-500">{columnTasks.length}</span>
                </div>

                {/* 좌우 여백은 카드 가장자리에 걸친 이동 버튼이 잘리지 않게 하기 위함이다. */}
                <div className="scrollbar-subtle -mx-3 flex-1 space-y-2 px-3 pb-2 pt-0.5 md:overflow-y-auto">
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
                </div>
              </div>
            );
          })}
        </div>
      </LayoutGroup>

      <TaskFormDrawer
        open={formState !== null}
        mode={formState?.mode ?? "create"}
        task={formState?.task}
        projectMembers={supabaseMode ? projectMembers : undefined}
        domains={supabaseMode ? supabaseDomains.domains : undefined}
        projectId={supabaseMode ? activeProjectId : undefined}
        defaultSprintId={selectedSprint?.id}
        onClose={() => setFormState(null)}
        onSubmit={handleFormSubmit}
        onRequestDelete={formState?.mode === "edit" ? () => setIsDeleteConfirmOpen(true) : undefined}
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

      <DeleteConfirmModal
        open={isDeleteConfirmOpen}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        onConfirm={handleDeleteConfirmed}
      />
      </div>
    </HydrationGate>
    </div>
  );
}
