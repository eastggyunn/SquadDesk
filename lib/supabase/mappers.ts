// Supabase Row(+조인 관계) -> 기존 화면이 쓰는 UI 타입(lib/types.ts) 변환.

import type { Assignee, Attachment, Bug, ChatMessage, ProjectDocument, Sprint, Task, TaskComment } from "@/lib/types";
import type { ChatChannel } from "@/lib/store/chat-store";
import type { SyncedAsset, SyncedAssetCategory } from "@/lib/store/synced-assets-store";
import type { WorkDomain } from "@/lib/store/work-domains-store";
import { formatChatTimestamp } from "@/lib/format";
import type { AssetCategoryRow, AttachmentRow, BugRow, ChatChannelRow, ChatMessageRow, DocumentRow, ProjectRow, SprintRow, TaskCommentRow, TaskRow, UserRow, WorkDomainRow } from "./schema";

// Task.assignee / Bug.reporter / ChatMessage.author는 UI 타입 상 필수 필드이지만,
// DB의 assignee_id/reporter_id/sender_id는 nullable(담당자 미배정, 탈퇴 사용자 등)이다.
// 화면 동작을 그대로 유지하기 위해 mapper 레벨에서 표시용 fallback을 채운다.
const UNASSIGNED: Assignee = { name: "미배정", role: "Unassigned" };
export const UNKNOWN_USER: Assignee = { name: "알 수 없음", role: "Unknown" };

/**
 * 보관 여부 판정의 단일 출처(서버 레이아웃과 클라이언트 훅이 같이 쓴다).
 * 마이그레이션 17 이전 DB에는 archived_at 컬럼이 없어 응답에서 통째로 빠지는데,
 * `!== null`로 보면 undefined가 걸려 모든 프로젝트가 보관 상태로 뒤집힌다.
 * 값이 실제로 있을 때만 보관으로 읽어, 미적용 DB를 "전부 활성"으로 다룬다.
 */
export function isProjectArchived(project: Pick<ProjectRow, "archived_at">): boolean {
  return Boolean(project.archived_at);
}

type DisplayUser = Pick<UserRow, "name" | "job_roles">;

export function mapUserRowToAssignee(user: DisplayUser | null | undefined, fallback: Assignee): Assignee {
  if (!user) return fallback;
  return { name: user.name, role: user.job_roles[0] ?? "Team" };
}

export function mapAttachmentRowToAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    name: row.original_filename,
    kind: row.kind,
    url: row.external_url ?? undefined,
    storagePath: row.storage_path ?? undefined,
  };
}

function mapAttachments(rows: AttachmentRow[]): Attachment[] | undefined {
  return rows.length > 0 ? rows.map(mapAttachmentRowToAttachment) : undefined;
}

export interface TaskRowWithRelations extends TaskRow {
  assignee: DisplayUser | null;
  attachments: AttachmentRow[];
}

export function mapTaskRowToTask(row: TaskRowWithRelations): Task {
  return {
    updatedAt: row.updated_at,
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    status: row.status,
    priority: row.priority,
    qaChecks: row.qa_checks,
    assignee: mapUserRowToAssignee(row.assignee, UNASSIGNED),
    assigneeId: row.assignee_id ?? undefined,
    startDate: row.start_date ?? undefined,
    dueDate: row.due_date ?? undefined,
    attachments: mapAttachments(row.attachments),
    domainId: row.domain_id ?? undefined,
    sprintId: row.sprint_id ?? undefined,
  };
}

export interface BugRowWithRelations extends BugRow {
  reporter: DisplayUser | null;
  assignee: DisplayUser | null;
  attachments: AttachmentRow[];
}

export function mapBugRowToBug(row: BugRowWithRelations): Bug {
  return {
    updatedAt: row.updated_at,
    id: row.id,
    title: row.title,
    severity: row.severity,
    location: row.location,
    reproductionSteps: row.reproduction_steps ?? "",
    consoleLog: row.console_log ?? undefined,
    assigneeId: row.assignee_id ?? undefined,
    assignee: row.assignee_id ? mapUserRowToAssignee(row.assignee, UNKNOWN_USER) : undefined,
    reporterId: row.reporter_id ?? undefined,
    reporter: mapUserRowToAssignee(row.reporter, UNKNOWN_USER),
    status: row.status,
    createdAt: row.created_at.slice(0, 10),
    taskId: row.task_id ?? undefined,
    foundBuildId: row.found_build_id ?? undefined,
    fixedBuildId: row.fixed_build_id ?? undefined,
    attachments: mapAttachments(row.attachments),
  };
}

export interface ChatMessageRowWithRelations extends ChatMessageRow {
  sender: DisplayUser | null;
  attachments: AttachmentRow[];
}

export function mapChatMessageRowToChatMessage(row: ChatMessageRowWithRelations): ChatMessage & { createdAt: string } {
  return {
    id: row.id,
    author: mapUserRowToAssignee(row.sender, UNKNOWN_USER),
    content: row.content,
    timestamp: formatChatTimestamp(new Date(row.created_at)),
    threadId: row.thread_id ?? undefined,
    createdAt: row.created_at,
    attachments: mapAttachments(row.attachments),
    senderId: row.sender_id ?? undefined,
  };
}

export function mapTaskCommentRowToTaskComment(row: TaskCommentRow & { author: DisplayUser | null }): TaskComment {
  return {
    id: row.id,
    taskId: row.task_id,
    author: mapUserRowToAssignee(row.author, UNKNOWN_USER),
    authorId: row.author_id ?? undefined,
    content: row.content,
    createdAt: row.created_at,
    mentionedUserIds: row.mentioned_user_ids,
  };
}

export function mapWorkDomainRowToWorkDomain(row: WorkDomainRow): WorkDomain {
  return { id: row.id, label: row.label, updatedAt: row.updated_at };
}

export function mapSprintRowToSprint(row: SprintRow): Sprint {
  return { id: row.id, name: row.name, startDate: row.start_date, endDate: row.end_date };
}

export function mapDocumentRowToDocument(row: DocumentRow): ProjectDocument {
  return {
    id: row.id,
    parentId: row.parent_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    authorId: row.author_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapChatChannelRowToChatChannel(row: ChatChannelRow): ChatChannel {
  return { id: row.id, name: row.name };
}

export function mapAssetCategoryRowToCategory(row: AssetCategoryRow): SyncedAssetCategory {
  return { id: row.id, label: row.label };
}

export interface LatestAssetSyncRowWithRelations {
  category_id: string;
  source_label: string;
  created_at: string;
  attachment: AttachmentRow;
}

export function mapLatestAssetSyncRowToSyncedAsset(row: LatestAssetSyncRowWithRelations): SyncedAsset {
  return {
    categoryId: row.category_id,
    attachment: mapAttachmentRowToAttachment(row.attachment),
    sourceLabel: row.source_label,
    updatedAt: row.created_at.slice(0, 10),
  };
}
