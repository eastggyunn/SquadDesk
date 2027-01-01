import { useRef } from "react";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { savedTarget, trackSave } from "@/lib/recovery/work";
import type { WorkEntry } from "@/lib/recovery/store";
import type { SavedAttachmentTarget } from "@/lib/supabase/repositories/attachments";
import type { Assignee, Bug } from "@/lib/types";
import type { BugDraft } from "@/lib/store/bugs-store";
import type { BugFormValues } from "@/components/bugs/bug-form-drawer";
import type { BugWriteInput } from "@/lib/supabase/repositories/bugs";

interface BugFormState {
  recovery?: WorkEntry;
  mode: "create" | "edit";
  bug?: Bug;
}

interface UseBugFormActionsArgs<T extends BugFormState> {
  supabaseMode: boolean;
  formState: T | null;
  currentUserAssignee: Assignee;
  supabaseSaveBug: (input: BugWriteInput, files: Map<string, File>, saved: SavedAttachmentTarget) => Promise<void>;
  supabaseDeleteBug: (bugId: string, updatedAt?: string) => Promise<void>;
  mockAddBug: (draft: BugDraft, reporter: Assignee) => void;
  mockUpdateBug: (bugId: string, draft: BugDraft) => void;
  mockDeleteBug: (bugId: string) => void;
}

/**
 * 버그 보드가 쓰는 버그 폼 제출·삭제 핸들러 — use-task-form-actions.ts와 같은 모양이다.
 * Supabase 경로는 저장(첨부 업로드 포함)이 끝난 뒤에만 폼을 닫는다 — 실패하면 예외가
 * 그대로 전파되어 BugForm이 폼을 연 채로 에러를 보여주고 재시도할 수 있게 한다.
 */
export function useBugFormActions<T extends BugFormState>({
  supabaseMode,
  formState,
  currentUserAssignee,
  supabaseSaveBug,
  supabaseDeleteBug,
  mockAddBug,
  mockUpdateBug,
  mockDeleteBug,
}: UseBugFormActionsArgs<T>) {
  const savedRecords = useRef(new WeakMap<T, SavedAttachmentTarget>());
  const { id: user } = useCurrentUser();
  const { activeProject } = useActiveProject();

  async function handleFormSubmit(values: BugFormValues) {
    if (supabaseMode) {
      const input: BugWriteInput = {
        title: values.title,
        severity: values.severity,
        assigneeId: values.assigneeId,
        location: values.location,
        status: values.status,
        reproductionSteps: values.reproductionSteps,
        consoleLog: values.consoleLog,
        taskId: values.taskId,
        foundBuildId: values.foundBuildId,
        fixedBuildId: values.fixedBuildId,
        attachments: values.attachments,
      };
      if (!formState) return;
      const saved = savedRecords.current.get(formState) ?? savedTarget(formState.bug, formState.recovery);
      savedRecords.current.set(formState, saved);
      const recovery = trackSave(user, activeProject?.id, saved, { kind: "bug", input }, values.pendingFiles);
      try {
        await supabaseSaveBug(input, values.pendingFiles, saved);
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

    if (formState?.mode === "edit" && formState.bug) {
      mockUpdateBug(formState.bug.id, values);
    } else {
      mockAddBug(values, currentUserAssignee);
    }
  }

  async function handleDeleteConfirmed() {
    if (!formState?.bug) return;
    if (supabaseMode) await supabaseDeleteBug(formState.bug.id, savedRecords.current.get(formState)?.updatedAt ?? formState.bug.updatedAt);
    else mockDeleteBug(formState.bug.id);
  }

  return { handleFormSubmit, handleDeleteConfirmed };
}
