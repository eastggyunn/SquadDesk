import type { SupabaseClient } from "@supabase/supabase-js";
import { Upload } from "tus-js-client";
import type { Attachment, AttachmentKind } from "@/lib/types";
import { inferAttachmentKind } from "@/components/kanban/attachment-icon";
import { clearUploadProgress, reportUploadProgress, setUploadActive } from "@/lib/upload-progress";
import type { AttachmentRow, AttachmentTargetType, Database } from "../schema";
import { getSupabaseEnv } from "../env";

type Client = SupabaseClient<Database>;

export const ATTACHMENTS_BUCKET = "attachments";

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  "png", "jpg", "jpeg", "gif", "webp", "svg",
  "xlsx", "xls", "csv",
  "zip", "apk", "ipa",
  "spine",
  "pdf", "doc", "docx", "ppt", "pptx", "txt", "log", "json",
];

export const MAX_ATTACHMENT_SIZE_BYTES = 50 * 1024 * 1024; // 50MB (Supabase 전역 업로드 제한과 동일)

/** 확장자/용량 제한을 벗어나면 한국어 안내 메시지를, 문제 없으면 null을 반환한다. */
export function validateAttachmentFile(file: File): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_ATTACHMENT_EXTENSIONS.includes(extension)) {
    return `지원하지 않는 파일 형식입니다: ${file.name}`;
  }
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    const maxMb = MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024);
    return `파일 크기가 ${maxMb}MB를 초과했습니다: ${file.name}`;
  }
  return null;
}

/**
 * Storage 경로에 쓸 파일 이름. Supabase Storage 키는 영문·숫자 위주의 ASCII만 받아서, 한글·공백이 섞이면
 * 업로드 자체가 "Invalid key"로 거부된다(한글 파일이 전부 업로드 실패하던 원인). 그래서 경로에는
 * ASCII만 남기고, 원래 이름은 attachments.original_filename에 저장돼 화면 표시와 다운로드 파일명에 그대로 쓰인다.
 * 같은 이름이 겹쳐도 경로에 첨부 id 폴더가 있어 충돌하지 않는다.
 */
function sanitizeFilenameForPath(filename: string): string {
  const dot = filename.lastIndexOf(".");
  const rawBase = dot > 0 ? filename.slice(0, dot) : filename;
  const extension = dot > 0 ? filename.slice(dot + 1).replace(/[^A-Za-z0-9]/g, "").toLowerCase() : "";
  const base = rawBase.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[_.]+|_+$/g, "") || "file";
  return extension ? `${base}.${extension}` : base;
}

function buildStoragePath(projectId: string, attachmentId: string, filename: string): string {
  return `${projectId}/${attachmentId}/${sanitizeFilenameForPath(filename)}`;
}

/** Supabase 이어 올리기(TUS)는 청크 크기가 정확히 6MB여야 한다. */
const RESUMABLE_CHUNK_SIZE = 6 * 1024 * 1024;

/**
 * Supabase Storage의 TUS 엔드포인트로 이어 올리기 업로드를 한다. 네트워크가 끊기면
 * retryDelays 간격으로 이어서 다시 시도하고, 같은 경로로 다시 호출하면(재시도/새로고침 후)
 * 이전에 올라간 지점부터 이어서 올린다. fingerprint에 storagePath를 넣는 이유: 기본
 * fingerprint는 파일 내용 정보만 써서, 같은 파일을 다른 작업에 첨부하면 남의 경로로
 * 이어 올리기를 시도하게 된다. 토큰은 요청마다 새로 읽어 긴 업로드 중 만료에 대비한다.
 */
async function uploadResumable(
  supabase: Client,
  storagePath: string,
  file: File,
  onProgress: (fraction: number) => void
): Promise<void> {
  const { url, anonKey } = getSupabaseEnv();

  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: `${url}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      chunkSize: RESUMABLE_CHUNK_SIZE,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      headers: { apikey: anonKey, "x-upsert": "false" },
      metadata: {
        bucketName: ATTACHMENTS_BUCKET,
        objectName: storagePath,
        contentType: file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      fingerprint: async (f) => ["squaddesk", storagePath, f.size, f.lastModified].join(":"),
      onBeforeRequest: async (req) => {
        const { data } = await supabase.auth.getSession();
        if (data.session) req.setHeader("authorization", `Bearer ${data.session.access_token}`);
      },
      onProgress: (bytesSent, bytesTotal) => onProgress(bytesTotal > 0 ? bytesSent / bytesTotal : 0),
      onSuccess: () => resolve(),
      onError: reject,
    });

    upload.findPreviousUploads().then((previous) => {
      if (previous.length > 0) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }, reject);
  });
}

interface AttachmentTarget {
  projectId: string;
  targetType: AttachmentTargetType;
  targetId: string;
  uploadedBy: string;
}

/**
 * 폼(작업·버그)이 파일을 놓는 즉시 Storage에 먼저 올려 둔 첨부(attachment id → storagePath).
 * 아직 attachments 행이 없어 "어디에도 연결되지 않은" 파일이다. 폼을 저장하면 uploadAttachment가
 * 다시 올리지 않고 행만 추가하고, 폼을 닫거나 목록에서 빼면 discardStagedUpload로 지운다.
 * upload-progress처럼 모듈 단위로 둬 tasks/bugs 저장 경로에 따로 실어 나르지 않는다.
 * (행이 없는 Storage 파일 삭제는 can_delete_attachment_object가 허용한다 — 00000000000019.)
 */
const stagedPaths = new Map<string, string>();

/** 파일을 Storage에만 먼저 올린다(진행률은 id로 upload-progress에 알린다). 실패하면 한국어 메시지로 던진다. */
export async function stageAttachmentUpload(
  supabase: Client,
  ctx: { projectId: string; id: string; file: File }
): Promise<void> {
  const validationError = validateAttachmentFile(ctx.file);
  if (validationError) throw new Error(validationError);
  const storagePath = buildStoragePath(ctx.projectId, ctx.id, ctx.file.name);
  setUploadActive(ctx.id, true);
  try {
    await uploadFileOnly(supabase, ctx, storagePath);
    stagedPaths.set(ctx.id, storagePath);
  } finally {
    setUploadActive(ctx.id, false);
  }
}

/** Storage에만 올린다(진행률은 id로 알린다). 실패하면 진행률을 지워 재시도가 0%부터 보이게 하고 한국어 메시지로 던진다. */
async function uploadFileOnly(supabase: Client, ctx: { id: string; file: File }, storagePath: string) {
  try {
    await uploadResumable(supabase, storagePath, ctx.file, (fraction) => reportUploadProgress(ctx.id, fraction));
  } catch {
    clearUploadProgress(ctx.id);
    throw new Error(`파일 업로드에 실패했습니다: ${ctx.file.name}`);
  }
}

/** 먼저 올려 두었지만 저장되지 않은 파일을 지운다(목록에서 뺐거나 폼을 닫았을 때). 없으면 아무것도 하지 않는다. */
export async function discardStagedUpload(supabase: Client, attachmentId: string): Promise<void> {
  const storagePath = stagedPaths.get(attachmentId);
  clearUploadProgress(attachmentId);
  if (!storagePath) return;
  stagedPaths.delete(attachmentId);
  const existing = await supabase.from("attachments").select("id")
    .eq("id", attachmentId).eq("storage_path", storagePath).maybeSingle();
  if (existing.error || existing.data) return;
  await supabase.storage.from(ATTACHMENTS_BUCKET).remove([storagePath]);
}

/**
 * 파일을 Storage에 이어 올리기(uploadResumable)로 올리고 attachments 메타데이터 행을
 * 추가한다. 이미 먼저 올려 둔 파일(stageAttachmentUpload)이면 다시 올리지 않고 행만 추가한다.
 * 진행률은 첨부 id로 lib/upload-progress에 알린다. Storage 업로드는
 * 성공했는데 메타데이터 저장이 실패하면(예: 네트워크 끊김) 고아 Storage 파일이
 * 남지 않도록 업로드한 파일을 즉시 삭제(보상 처리)하고 에러를 던진다. 호출부가
 * 이후 자기만의 보상 처리를 해야 할 때(예: synced-assets.ts) storage_path를
 * 다시 계산하지 않도록 반환한다.
 */
export async function uploadAttachment(
  supabase: Client,
  ctx: AttachmentTarget & { id: string; file: File }
): Promise<{ storagePath: string }> {
  const validationError = validateAttachmentFile(ctx.file);
  if (validationError) throw new Error(validationError);

  const staged = stagedPaths.get(ctx.id);
  if (staged) {
    // 행을 넣다 실패하면 아래 보상 처리가 파일을 지우므로, 다시 시도할 때는 처음부터 올린다.
    stagedPaths.delete(ctx.id);
    return recordUpload(supabase, ctx, staged);
  }

  const storagePath = buildStoragePath(ctx.projectId, ctx.id, ctx.file.name);

  setUploadActive(ctx.id, true);
  try {
    return await uploadAndRecord(supabase, ctx, storagePath);
  } finally {
    setUploadActive(ctx.id, false);
  }
}

async function uploadAndRecord(
  supabase: Client,
  ctx: AttachmentTarget & { id: string; file: File },
  storagePath: string
): Promise<{ storagePath: string }> {
  // 성공하면 진행률을 100%로 둔다 — 지우면 칩이 사라지기 직전 "업로드 중..."으로 깜빡인다.
  // 정리는 표시하던 UploadingLabel이 언마운트될 때 한다.
  await uploadFileOnly(supabase, ctx, storagePath);
  return recordUpload(supabase, ctx, storagePath);
}

async function recordUpload(
  supabase: Client,
  ctx: AttachmentTarget & { id: string; file: File },
  storagePath: string
): Promise<{ storagePath: string }> {
  const { error: insertError } = await supabase.from("attachments").insert({
    id: ctx.id,
    project_id: ctx.projectId,
    target_type: ctx.targetType,
    target_id: ctx.targetId,
    original_filename: ctx.file.name,
    storage_path: storagePath,
    mime_type: ctx.file.type || null,
    size_bytes: ctx.file.size,
    kind: inferAttachmentKind(ctx.file.name),
    uploaded_by: ctx.uploadedBy,
  });

  if (insertError) {
    const existing = await supabase.from("attachments").select("storage_path")
      .eq("id", ctx.id).eq("project_id", ctx.projectId)
      .eq("target_type", ctx.targetType).eq("target_id", ctx.targetId).maybeSingle();
    if (existing.data?.storage_path === storagePath) return { storagePath };
    if (existing.error) {
      stagedPaths.set(ctx.id, storagePath);
      throw new Error(`파일 저장 결과를 확인하지 못했습니다: ${ctx.file.name}`);
    }
    clearUploadProgress(ctx.id);
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove([storagePath]);
    throw new Error(`파일 정보를 저장하지 못해 업로드를 취소했습니다: ${ctx.file.name}`);
  }

  return { storagePath };
}

/** 외부 링크(Figma 등)형 첨부의 메타데이터 행만 추가한다 — Storage 업로드는 없다. */
export async function insertLinkAttachment(
  supabase: Client,
  ctx: AttachmentTarget & { id: string; name: string; url: string; kind: AttachmentKind }
): Promise<void> {
  const { error } = await supabase.from("attachments").insert({
    id: ctx.id,
    project_id: ctx.projectId,
    target_type: ctx.targetType,
    target_id: ctx.targetId,
    original_filename: ctx.name,
    external_url: ctx.url,
    kind: ctx.kind,
    uploaded_by: ctx.uploadedBy,
  });
  if (error) throw new Error(`링크 첨부를 저장하지 못했습니다: ${ctx.name}`);
}

export async function deleteAttachmentRow(
  supabase: Client,
  row: { id: string; storage_path: string | null }
): Promise<void> {
  if (row.storage_path) {
    const { error: removeError } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove([row.storage_path]);
    if (removeError) throw new Error("첨부파일 삭제에 실패했습니다. 다시 시도해주세요.");
  }
  const { error } = await supabase.from("attachments").delete().eq("id", row.id);
  if (error) throw new Error("첨부파일 정보를 삭제하지 못했습니다. 다시 시도해주세요.");
}

export interface SavedAttachmentTarget {
  updatedAt?: string;
  id?: string;
  createId?: string;
  body?: string;
  knownAttachments: Set<string>;
}

/**
 * 채팅 메시지에 달린 첨부 하나만 지운다(메시지 본문·다른 첨부는 그대로 둔다).
 * 실제 삭제 권한 경계는 attachments/storage.objects의 RLS 정책(발신자만
 * 허용, 00000000000019_chat_attachment_delete_hardening.sql)이다. 그 전에
 * assert_can_delete_chat_attachment RPC를 먼저 호출해, RLS가 조용히 0행을
 * 거르는 대신 구체적인 한국어 사유(작성자 아님/보관됨 등)를 먼저 받는다.
 *
 * storage_path는 브라우저 state가 아니라 이 RPC가 DB에서 막 조회해 돌려준
 * 값만 쓴다(00000000000020_attachment_integrity_hardening.sql) — 호출부가
 * 임의의(혹은 오래된) 경로를 넘겨 다른 파일을 지우는 일이 없도록, id와 경로를
 * 항상 같은 조회로 짝짓는다. 통과하면 deleteAttachmentRow를 그대로 재사용해
 * Storage 우선 삭제 → 메타데이터 삭제 순서를 작업/버그 첨부 삭제와 동일하게
 * 유지한다.
 *
 * 이미 지워진 첨부(예: 다른 탭에서 먼저 삭제됨)에 대한 재시도는 RPC가
 * "찾을 수 없습니다" 오류를 던지는데, 목표 상태(첨부가 없음)는 이미
 * 달성됐으므로 이 경우엔 성공으로 취급한다.
 */
export async function deleteChatAttachment(supabase: Client, attachment: { id: string }): Promise<void> {
  const { data: storagePath, error: assertError } = await supabase.rpc("assert_can_delete_chat_attachment", {
    p_attachment_id: attachment.id,
  });
  if (assertError) {
    if (assertError.message.includes("찾을 수 없습니다")) return;
    throw new Error(assertError.message);
  }
  await deleteAttachmentRow(supabase, { id: attachment.id, storage_path: storagePath ?? null });
}

/** 작업/버그 삭제 시 함께 정리한다 — 연결된 모든 첨부의 Storage 객체와 메타데이터 행을 지운다. */
export async function deleteAttachmentsForTarget(
  supabase: Client,
  targetType: AttachmentTargetType,
  targetId: string,
  projectId?: string
): Promise<void> {
  const query = supabase
    .from("attachments")
    .select("id, storage_path")
    .eq("target_type", targetType)
    .eq("target_id", targetId);
  const { data, error } = await (projectId ? query.eq("project_id", projectId) : query);
  if (error) throw error;
  if (!data || data.length === 0) return;

  const storagePaths = data.map((row) => row.storage_path).filter((path): path is string => Boolean(path));
  if (storagePaths.length > 0) {
    const { error: removeError } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove(storagePaths);
    if (removeError) throw removeError;
  }

  const { error: deleteError } = await supabase
    .from("attachments")
    .delete()
    .in("id", data.map((row) => row.id));
  if (deleteError) throw deleteError;
}

/**
 * 폼에서 최종 확정된 첨부 목록(finalAttachments)과 아직 업로드되지 않은 로컬 파일
 * (pendingFiles, id로 매칭)을 받아 DB 상태와 맞춘다: 목록에서 빠진 기존 첨부는
 * 삭제하고, pendingFiles에 있는 새 항목은 업로드하고, url만 있는 새 항목은 링크로
 * 저장한다. 이미 존재하는 항목은 건드리지 않는다 — 그래서 도중에 실패해도 같은
 * 인자로 다시 호출하면(재시도) 이미 끝난 항목은 건너뛰고 이어서 처리된다.
 */
export async function syncAttachments(
  supabase: Client,
  ctx: AttachmentTarget,
  finalAttachments: Attachment[],
  pendingFiles: Map<string, File>,
  knownAttachments: Set<string>
): Promise<void> {
  const { data: existingRows, error } = await supabase
    .from("attachments")
    .select("id, storage_path")
    .eq("project_id", ctx.projectId)
    .eq("target_type", ctx.targetType)
    .eq("target_id", ctx.targetId);
  if (error) throw error;

  const existingById = new Map((existingRows ?? []).map((row) => [row.id, row]));
  const finalIds = new Set(finalAttachments.map((attachment) => attachment.id));
  for (const id of finalIds) {
    if (existingById.has(id)) stagedPaths.delete(id);
  }

  const toAdd = finalAttachments.filter((attachment) => !existingById.has(attachment.id));
  for (const attachment of toAdd) {
    const file = pendingFiles.get(attachment.id);
    knownAttachments.add(attachment.id);
    if (file) {
      await uploadAttachment(supabase, { ...ctx, id: attachment.id, file });
    } else if (attachment.url) {
      await insertLinkAttachment(supabase, {
        ...ctx,
        id: attachment.id,
        name: attachment.name,
        url: attachment.url,
        kind: attachment.kind,
      });
    }
  }

  for (const row of existingRows ?? []) {
    if (!knownAttachments.has(row.id) || finalIds.has(row.id)) continue;
    if (ctx.targetType === "task" || ctx.targetType === "bug") {
      // DB 트리거가 같은 트랜잭션에서 Storage 정리를 예약한다.
      const { error } = await supabase.from("attachments").delete().eq("id", row.id).select("id").single();
      if (error) throw error;
    } else {
      await deleteAttachmentRow(supabase, row);
    }
  }
}

/** 여러 작업/버그의 첨부를 한 번에 조회해 target_id별로 묶는다 (enrichTasks/enrichBugs용). */
export async function listAttachmentsForTargets(
  supabase: Client,
  targetType: AttachmentTargetType,
  targetIds: string[]
): Promise<Map<string, AttachmentRow[]>> {
  const map = new Map<string, AttachmentRow[]>();
  if (targetIds.length === 0) return map;

  const pageSize = 500;
  let afterId: string | undefined;
  for (;;) {
    let query = supabase.from("attachments").select("*").eq("target_type", targetType)
      .in("target_id", targetIds).order("id").limit(pageSize);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data) {
      const list = map.get(row.target_id);
      if (list) list.push(row);
      else map.set(row.target_id, [row]);
    }
    if (data.length < pageSize) return map;
    afterId = data[data.length - 1].id;
  }
}

/** 제한 시간이 있는 signed URL을 받아 실제 파일 다운로드를 시작한다. */
export async function downloadAttachment(
  supabase: Client,
  attachment: { storagePath: string; name: string }
): Promise<void> {
  const { data, error } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .createSignedUrl(attachment.storagePath, 60, { download: attachment.name });
  if (error || !data) throw new Error("다운로드 링크를 만들지 못했습니다. 다시 시도해주세요.");
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

const PREVIEW_SIGNED_URL_TTL_SECONDS = 120;

/**
 * 미리보기용 signed URL. downloadAttachment와 달리 `download` 옵션을 주지 않아
 * <img src>로 바로 렌더할 수 있다(Content-Disposition이 attachment로 강제되지
 * 않는다). 항상 private 버킷의 시간 제한 URL만 만든다 — public URL이나 영구
 * 링크는 절대 만들지 않는다. 반환값은 호출부가 컴포넌트 상태로만 들고 있어야
 * 하고, localStorage나 DB에 저장해서는 안 된다.
 */
export async function createAttachmentPreviewUrl(supabase: Client, storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .createSignedUrl(storagePath, PREVIEW_SIGNED_URL_TTL_SECONDS);
  if (error || !data) throw new Error("미리보기 링크를 만들지 못했습니다. 다시 시도해주세요.");
  return data.signedUrl;
}
