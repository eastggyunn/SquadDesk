import { useSyncExternalStore } from "react";

/**
 * 진행 중인 첨부 업로드의 진행률(attachment id → 0~100 정수 %). uploadAttachment가
 * 쓰고, 화면(작업/버그 폼, 채팅 칩)이 id별로 구독한다. 업로드 경로(폼 제출 →
 * syncAttachments, 채팅 runUpload 등)마다 콜백을 실어 나르지 않으려고 모듈 단위
 * 저장소로 둔다 — 첨부 id는 업로드 전에 클라이언트가 이미 만들어 둔 값이다.
 * 정수 %로 반올림해 저장하므로 구독자는 1% 단위로만 다시 렌더된다.
 */
const percentById = new Map<string, number>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function reportUploadProgress(attachmentId: string, fraction: number) {
  const percent = Math.min(100, Math.max(0, Math.floor(fraction * 100)));
  if (percentById.get(attachmentId) === percent) return;
  percentById.set(attachmentId, percent);
  emit();
}

export function clearUploadProgress(attachmentId: string) {
  if (percentById.delete(attachmentId)) emit();
}

/** 진행률을 아직 모르면 null(업로드 전, 실패 후, 표시가 사라진 뒤). */
export function useUploadProgress(attachmentId: string): number | null {
  return useSyncExternalStore(
    subscribe,
    () => percentById.get(attachmentId) ?? null,
    () => null
  );
}

/** 여러 첨부의 진행률(모르면 0)을 한 번에 구독한다 — 드롭존이 여러 파일을 합친 진행률을 그린다. */
export function useUploadPercents(attachmentIds: string[]): number[] {
  const joined = useSyncExternalStore(
    subscribe,
    () => attachmentIds.map((id) => percentById.get(id) ?? 0).join(","),
    () => ""
  );
  return joined ? joined.split(",").map(Number) : [];
}

/**
 * 지금 전송·저장 중인 업로드의 attachment id. 진행률(percentById)은 성공 후에도 100%로
 * 남으므로 "진행 중인가"는 따로 센다 — 페이지를 떠날 때 경고할지(UploadLeaveGuard) 판단용.
 */
const activeUploadIds = new Set<string>();

export function setUploadActive(attachmentId: string, active: boolean) {
  if (active) activeUploadIds.add(attachmentId);
  else activeUploadIds.delete(attachmentId);
}

export function hasActiveUploads(): boolean {
  return activeUploadIds.size > 0;
}
