"use client";

import { useEffect, useRef, useState } from "react";
import type { Attachment } from "@/lib/types";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import {
  createAttachmentPreviewUrl,
  discardStagedUpload,
  downloadAttachment,
  stageAttachmentUpload,
  validateAttachmentFile,
} from "@/lib/supabase/repositories/attachments";
import { clearUploadProgress } from "@/lib/upload-progress";

export type UploadStatus = "uploading" | "done" | "error";

export interface UploadState {
  status: UploadStatus;
  /** 실패 사유(한국어). */
  error?: string;
  /** 형식·용량 검사에서 걸린 파일은 다시 올려도 같으므로 false. */
  retryable: boolean;
}

/**
 * TaskForm/BugForm/채팅이 Supabase 모드에서 AttachmentPicker와 실 업로드 사이를 잇는
 * 공유 상태. 아직 attachments 행이 없는 로컬 파일을 attachment id 기준으로 들고 있다가
 * 제출 시 넘겨준다(행 추가는 리포지토리 레이어 syncAttachments가 한다).
 *
 * stageProjectId를 주면(작업·버그 폼) 파일을 놓는 즉시 Storage에 먼저 올리고(stageAttachmentUpload)
 * 파일별 상태(올리는 중/완료/실패)를 uploadStates로 알려 준다 — 드롭존이 실제 진행률과 결과를 보여 준다.
 * 목록에서 빼거나 폼을 저장하지 않고 닫으면 먼저 올린 파일을 지운다. 저장하면 행만 추가된다.
 */
export function useAttachmentUploadState(initial: Attachment[], options: { stageProjectId?: string | null; recovered?: Map<string, File> } = {}) {
  const { stageProjectId } = options;
  const [attachments, setAttachmentsState] = useState<Attachment[]>(initial);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadStates, setUploadStates] = useState<Record<string, UploadState>>({});
  const pendingFilesRef = useRef<Map<string, File>>(options.recovered ?? new Map());
  /** 아직 목록에 남아 있는 첨부 id — 올리는 도중 빠진 파일은 끝나는 대로 지운다. */
  const liveIdsRef = useRef<Set<string>>(new Set(initial.map((attachment) => attachment.id)));

  /** 폼이 닫힌 뒤 끝난 업로드는 결과를 그릴 곳이 없어 지운다. */
  const mountedRef = useRef(true);

  function setUploadState(id: string, state: UploadState | null) {
    setUploadStates((prev) => {
      if (!state && !(id in prev)) return prev;
      const next = { ...prev };
      if (state) next[id] = state;
      else delete next[id];
      return next;
    });
  }

  // 저장하지 않고 닫으면 먼저 올려 둔 파일을 지운다(저장된 파일은 이미 목록에서 빠져 아무 일도 없다).
  useEffect(() => {
    const pendingFiles = pendingFilesRef.current;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!stageProjectId) return;
      const supabase = getBrowserSupabaseClient();
      for (const id of Array.from(pendingFiles.keys())) discardStagedUpload(supabase, id).catch(() => {});
    };
  }, [stageProjectId]);

  function stage(id: string) {
    const file = pendingFilesRef.current.get(id);
    if (!file || !stageProjectId) return;
    setUploadState(id, { status: "uploading", retryable: true });
    const supabase = getBrowserSupabaseClient();
    stageAttachmentUpload(supabase, { projectId: stageProjectId, id, file }).then(
      () => {
        if (!mountedRef.current || !liveIdsRef.current.has(id)) {
          discardStagedUpload(supabase, id).catch(() => {});
          setUploadState(id, null);
          return;
        }
        // 완료는 상태로 보여 주므로 진행률 저장소의 100%는 바로 정리한다.
        clearUploadProgress(id);
        setUploadState(id, { status: "done", retryable: false });
      },
      (err: unknown) =>
        setUploadState(id, {
          status: "error",
          error: err instanceof Error ? err.message : "파일 업로드에 실패했습니다.",
          retryable: true,
        })
    );
  }

  function setAttachments(next: Attachment[]) {
    const nextIds = new Set(next.map((attachment) => attachment.id));
    for (const id of Array.from(pendingFilesRef.current.keys())) {
      if (nextIds.has(id)) continue;
      pendingFilesRef.current.delete(id);
      setUploadState(id, null);
      if (stageProjectId) discardStagedUpload(getBrowserSupabaseClient(), id).catch(() => {});
    }
    liveIdsRef.current = nextIds;
    setAttachmentsState(next);
  }

  function handleFilesAdded(items: { attachment: Attachment; file: File }[]) {
    const errors: string[] = [];
    const invalidIds = new Set<string>();

    for (const { attachment, file } of items) {
      const validationError = validateAttachmentFile(file);
      if (validationError) {
        errors.push(validationError);
        invalidIds.add(attachment.id);
        if (stageProjectId) setUploadState(attachment.id, { status: "error", error: validationError, retryable: false });
      } else {
        pendingFilesRef.current.set(attachment.id, file);
        liveIdsRef.current.add(attachment.id);
        stage(attachment.id);
      }
    }

    if (errors.length > 0) {
      // 먼저 올리는 폼은 드롭존이 실패를 보여 주므로 아래 문구는 채팅에서만 쓴다.
      if (!stageProjectId) setUploadError(errors.join(" "));
      setAttachmentsState((prev) => prev.filter((attachment) => !invalidIds.has(attachment.id)));
    }
  }

  async function handleDownload(attachment: Attachment) {
    if (!attachment.storagePath) return;
    try {
      await downloadAttachment(getBrowserSupabaseClient(), {
        storagePath: attachment.storagePath,
        name: attachment.name,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "다운로드에 실패했습니다.");
    }
  }

  /**
   * 미리보기용 signed URL을 만든다. AttachmentPicker에 그대로 넘겨 이미지 첨부를
   * 눌렀을 때 지연 호출된다 — storagePath가 없으면(업로드가 아직 끝나지 않은 로컬
   * 파일 등) 파일이 없다는 한국어 메시지로 거부해 모달이 "파일 없음" 상태를 보여줄
   * 수 있게 한다.
   */
  async function resolvePreviewUrl(attachment: Attachment): Promise<string> {
    if (!attachment.storagePath) throw new Error("파일을 찾을 수 없습니다.");
    return createAttachmentPreviewUrl(getBrowserSupabaseClient(), attachment.storagePath);
  }

  return {
    attachments,
    setAttachments,
    pendingFiles: pendingFilesRef.current,
    uploadError,
    setUploadError,
    handleFilesAdded,
    uploadStates,
    /** 하나라도 올리는 중이면 저장을 막는다(저장이 같은 파일을 또 올리지 않게). */
    isUploading: Object.values(uploadStates).some((state) => state.status === "uploading"),
    retryUpload: stage,
    handleDownload,
    resolvePreviewUrl,
  };
}
