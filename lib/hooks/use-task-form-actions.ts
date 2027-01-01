import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { useRef } from "react";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { savedTarget, trackSave } from "@/lib/recovery/work";
import type { WorkEntry } from "@/lib/recovery/store";
import type { SavedAttachmentTarget } from "@/lib/supabase/repositories/attachments";
import type { Task } from "@/lib/types";
import type { TaskDraft } from "@/lib/store/tasks-store";
import type { TaskFormValues } from "@/components/kanban/task-form-drawer";
import type { TaskWriteInput } from "@/lib/supabase/repositories/tasks";

interface TaskFormState {
  recovery?: WorkEntry;
  mode: "create" | "edit";
  task?: Task;
}

interface UseTaskFormActionsArgs<T extends TaskFormState> {
  supabaseMode: boolean;
  formState: T | null;
  supabaseSaveTask: (input: TaskWriteInput, files: Map<string, File>, saved: SavedAttachmentTarget) => Promise<void>;
  supabaseDeleteTask: (taskId: string, updatedAt?: string) => Promise<void>;
  mockAddTask: (draft: TaskDraft) => void;
  mockUpdateTask: (taskId: string, draft: TaskDraft) => void;
  mockDeleteTask: (taskId: string) => void;
}

/**
 * 칸반/일정/업무 영역 화면이 공유하는 작업 폼 제출·삭제 핸들러. supabaseMode에 따라
 * Supabase 작업(TaskWriteInput)과 Zustand 목업 draft 중 하나로 값을 변환해 위임한다.
 * Supabase 경로는 저장(첨부 업로드 포함)이 끝난 뒤에만 폼을 닫는다 — 실패하면 예외가
 * 그대로 전파되어 TaskForm이 폼을 연 채로 에러를 보여주고 재시도할 수 있게 한다.
 */
export function useTaskFormActions<T extends TaskFormState>({
  supabaseMode,
  formState,
  supabaseSaveTask,
  supabaseDeleteTask,
  mockAddTask,
  mockUpdateTask,
  mockDeleteTask,
}: UseTaskFormActionsArgs<T>) {
  const savedRecords = useRef(new WeakMap<T, SavedAttachmentTarget>());
  const { id: user } = useCurrentUser();
  const { activeProject } = useActiveProject();

  async function handleFormSubmit(values: TaskFormValues) {
    if (supabaseMode) {
      const input: TaskWriteInput = {
        title: values.title,
        description: values.description,
        status: values.status,
        assigneeId: values.assigneeId ?? "",
        priority: values.priority,
        qaChecks: values.qaChecks,
        startDate: values.startDate || undefined,
        dueDate: values.dueDate || undefined,
        domainId: values.domainId,
        sprintId: values.sprintId,
        attachments: values.attachments,
      };
      if (!formState) return;
      const saved = savedRecords.current.get(formState) ?? savedTarget(formState.task, formState.recovery);
      savedRecords.current.set(formState, saved);
      const recovery = trackSave(user, activeProject?.id, saved, { kind: "task", input }, values.pendingFiles,
        values.publications.map(({ attachment, requestId, categoryId }) => ({ id: attachment.id, requestId, categoryId })));
      try {
        await supabaseSaveTask(input, values.pendingFiles, saved);
        if (values.publications.length) recovery.publish();
        for (const { attachment, categoryId, requestId } of values.publications) {
          const result = await getBrowserSupabaseClient().rpc("publish_task_attachment", {
            p_request: requestId, p_category: categoryId, p_attachment: attachment.id, p_label: input.title,
          });
          if (result.error) throw new Error("파일 게시에 실패했습니다. 분류를 확인하고 다시 시도해 주세요.");
          recovery.publish(requestId);
        }
        recovery.success();
      } catch (error) {
        recovery.failed();
        if (saved.body && saved.id) {
          const detail = error instanceof Error ? error.message : "첨부 상태를 확인해 주세요.";
          throw new Error("저장된 본문이 있습니다. 변경 사항과 첨부를 확인하고 다시 시도해 주세요. " + detail);
        }
        throw error;
      }
      return;
    }

    const draft: TaskDraft = {
      title: values.title,
      description: values.description || undefined,
      status: values.status,
      assignee: { name: values.assigneeName, role: values.assigneeRole },
      startDate: values.startDate || undefined,
      dueDate: values.dueDate || undefined,
      priority: values.priority,
      qaChecks: values.qaChecks,
      attachments: values.attachments,
      domainId: values.domainId,
      sprintId: values.sprintId,
    };

    if (formState?.mode === "edit" && formState.task) {
      mockUpdateTask(formState.task.id, draft);
    } else {
      mockAddTask(draft);
    }
  }

  async function handleDeleteConfirmed() {
    if (!formState?.task) return;
    if (supabaseMode) await supabaseDeleteTask(formState.task.id, savedRecords.current.get(formState)?.updatedAt ?? formState.task.updatedAt);
    else mockDeleteTask(formState.task.id);
  }

  return { handleFormSubmit, handleDeleteConfirmed };
}
