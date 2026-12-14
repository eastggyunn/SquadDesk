import { useRef } from "react";
import type { SavedAttachmentTarget } from "@/lib/supabase/repositories/attachments";
import type { Assignee, Bug } from "@/lib/types";
import type { BugDraft } from "@/lib/store/bugs-store";
import type { BugFormValues } from "@/components/bugs/bug-form-drawer";
import type { BugWriteInput } from "@/lib/supabase/repositories/bugs";

interface BugFormState {
  mode: "create" | "edit";
  bug?: Bug;
}

interface UseBugFormActionsArgs<T extends BugFormState> {
  supabaseMode: boolean;
  formState: T | null;
  setFormState: (state: T | null) => void;
  setIsDeleteConfirmOpen: (open: boolean) => void;
  currentUserAssignee: Assignee;
  supabaseSaveBug: (input: BugWriteInput, files: Map<string, File>, saved: SavedAttachmentTarget) => Promise<void>;
  supabaseDeleteBug: (bugId: string, updatedAt?: string) => void;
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
  setFormState,
  setIsDeleteConfirmOpen,
  currentUserAssignee,
  supabaseSaveBug,
  supabaseDeleteBug,
  mockAddBug,
  mockUpdateBug,
  mockDeleteBug,
}: UseBugFormActionsArgs<T>) {
  const savedRecords = useRef(new WeakMap<T, SavedAttachmentTarget>());

  async function handleFormSubmit(values: BugFormValues) {
    if (supabaseMode) {
      const input: BugWriteInput = {
        title: values.title,
        severity: values.severity,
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
      const saved = savedRecords.current.get(formState) ?? {
        id: formState.bug?.id,
        updatedAt: formState.bug?.updatedAt,
        knownAttachments: new Set(formState.bug?.attachments?.map((attachment) => attachment.id)),
      };
      savedRecords.current.set(formState, saved);
      await supabaseSaveBug(input, values.pendingFiles, saved);
      setFormState(null);
      return;
    }

    if (formState?.mode === "edit" && formState.bug) {
      mockUpdateBug(formState.bug.id, values);
    } else {
      mockAddBug(values, currentUserAssignee);
    }

    setFormState(null);
  }

  function handleDeleteConfirmed() {
    if (!formState?.bug) return;
    if (supabaseMode) supabaseDeleteBug(formState.bug.id, savedRecords.current.get(formState)?.updatedAt ?? formState.bug.updatedAt);
    else mockDeleteBug(formState.bug.id);
    setIsDeleteConfirmOpen(false);
    setFormState(null);
  }

  return { handleFormSubmit, handleDeleteConfirmed };
}
