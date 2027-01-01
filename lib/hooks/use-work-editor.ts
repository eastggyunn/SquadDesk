"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** 한 편집 세션의 폼, 삭제 확인, 저장 중 닫힘 방지를 한 곳에서 관리한다. */
export function useWorkEditor<T extends object>() {
  const [formState, renderForm] = useState<T | null>(null);
  const [isDeleteConfirmOpen, showDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const current = useRef<T | null>(null);
  const pending = useRef(false);
  const failed = useRef(false);
  const [discard, setDiscard] = useState<{ next: T | null } | null>(null);

  const setFormState = useCallback((next: T | null) => {
    if (pending.current) return false;
    if (failed.current) {
      setDiscard({ next });
      return false;
    }
    failed.current = false;
    current.current = next;
    renderForm(next);
    showDelete(false);
    setDeleteError(undefined);
    return true;
  }, []);

  useEffect(() => {
    function protect(event: BeforeUnloadEvent) {
      if (pending.current || failed.current) event.preventDefault();
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, []);

  function setIsDeleteConfirmOpen(open: boolean) {
    if (pending.current) return;
    setDeleteError(undefined);
    showDelete(open);
  }

  async function submit(action: () => Promise<void>, remove = false) {
    // 상태 렌더 전 연타와 퇴장 애니메이션 중 발생한 이전 폼의 이벤트도 막는다.
    if (!formState || formState !== current.current || pending.current) return;
    pending.current = true;
    if (remove) {
      setDeleting(true);
      setDeleteError(undefined);
    }
    try {
      await action();
      if (formState === current.current) {
        setDiscard(null);
        failed.current = false;
        current.current = null;
        showDelete(false);
        renderForm(null);
      }
    } catch (err) {
      if (!remove) {
        failed.current = true;
        throw err;
      }
      setDeleteError(err instanceof Error ? err.message : "삭제하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      pending.current = false;
      if (remove) setDeleting(false);
    }
  }

  const discardDialog = {
    open: discard !== null,
    description: "저장하지 못한 편집기를 닫을까요?",
    helperText: "마지막 저장 시도는 프로필의 저장 복구함에 남습니다. 이후 수정한 내용은 다시 저장해 주세요.",
    confirmLabel: "편집기 닫기",
    onCancel: () => setDiscard(null),
    onConfirm: () => {
      if (!discard || pending.current) return;
      failed.current = false;
      setDiscard(null);
      setFormState(discard.next);
    },
  };

  return { discardDialog, formState, setFormState, submit, isDeleteConfirmOpen, setIsDeleteConfirmOpen, deleting, deleteError };
}
