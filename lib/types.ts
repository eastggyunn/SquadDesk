export type TaskStatus = "Todo" | "In Progress" | "QA" | "Done";
export type TaskPriority = "High" | "Medium" | "Low";

// Task.assignee / Bug.reporter / ChatMessage.author 필드는 required이지만, DB의
// 대응 컬럼(assignee_id/reporter_id/sender_id)은 nullable이다 — lib/supabase/mappers.ts가
// 미배정/탈퇴 사용자를 표시용 fallback Assignee로 채워 이 요구사항을 만족시킨다.
export interface Assignee {
  name: string;
  role: string;
}

export type AttachmentKind = "image" | "spreadsheet" | "build" | "spine" | "figma" | "link" | "other";

export interface Attachment {
  id: string;
  name: string;
  kind: AttachmentKind;
  url?: string;
  /** Supabase Storage 경로. 실제 업로드 파일에만 있고, 외부 링크형 첨부(url만 있는 경우)는 없다. */
  storagePath?: string;
}

export type QaCheck = { label: string; done: boolean };

export interface Task {
  qaChecks?: QaCheck[];
  updatedAt?: string;
  id: string;
  title: string;
  /** 본문 — 완료 기준·사양·참고 링크 등. 없으면 빈 값. */
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: Assignee;
  assigneeId?: string;
  startDate?: string;
  dueDate?: string;
  attachments?: Attachment[];
  domainId?: string;
  /** 속한 스프린트. 없으면 백로그(어느 스프린트에도 들어가지 않은 작업). */
  sprintId?: string;
}

/**
 * 프로젝트 안에서 기간을 정해 작업을 묶는 단위. 날짜는 "YYYY-MM-DD".
 * 일정이 아직 정해지지 않은 마일스톤은 시작일·종료일이 둘 다 null(기간 미정)이다.
 */
export interface Sprint {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
}

/** 문서를 만든 템플릿. DB documents.kind와 같은 값(00000000000034). */
export type DocumentKind = "page" | "decision" | "playtest" | "retro" | "meeting";

/** 프로젝트 문서 — 마크다운 본문, parentId로 최대 3단계 트리. */
export interface ProjectDocument {
  id: string;
  parentId: string | null;
  kind: DocumentKind;
  title: string;
  body: string;
  authorId: string | null;
  createdAt: string;
  /** 저장할 때 낙관적 잠금 기준으로 쓴다. */
  updatedAt: string;
}

export type DocumentListItem = Pick<ProjectDocument, "id" | "parentId" | "kind" | "title">;

/** 문서 ↔ 작업 연결(00000000000035). */
export interface DocumentTaskLink {
  documentId: string;
  taskId: string;
}

export type BugSeverity = "Blocker" | "High" | "Medium" | "Low";
export type BugStatus = "Open" | "In Progress" | "Resolved" | "Closed";

export interface Bug {
  foundBuildId?: string;
  fixedBuildId?: string;
  updatedAt?: string;
  id: string;
  title: string;
  severity: BugSeverity;
  location: string;
  reproductionSteps: string;
  consoleLog?: string;
  assignee?: Assignee;
  assigneeId?: string;
  reporterId?: string;
  reporter: Assignee;
  status: BugStatus;
  createdAt: string;
  taskId?: string;
  attachments?: Attachment[];
}

export interface ChatMessage {
  threadId?: string;
  id: string;
  author: Assignee;
  content: string;
  timestamp: string;
  attachments?: Attachment[];
  /** 발신자(users.id). 첨부파일 삭제 등 "작성자만" 권한을 클라이언트에서 판단할 때 쓴다. Supabase 모드에서만 채워진다. */
  senderId?: string;
}

export interface TaskComment {
  id: string;
  taskId: string;
  author: Assignee;
  /** 작성자(users.id). "본인 댓글만 삭제" 판단용 — Supabase 모드에서만 채워진다. */
  authorId?: string;
  content: string;
  /** ISO 시각. */
  createdAt: string;
  /** 작성할 때 @로 고른 멤버 id(목업 모드는 이름). 본문 강조와 알림 대상이 된다. */
  mentionedUserIds: string[];
}

/** 알림 종류. supabase/migrations/…31_github_builds.sql의 notifications_kind_check와 같다. */
export type NotificationKind =
  | "task_comment_mention"
  | "task_comment"
  | "chat_mention"
  | "task_assigned"
  | "bug_assigned"
  | "task_status_changed"
  | "bug_status_changed"
  | "task_due_soon"
  | "build_ready"
  | "build_linked";

/** 상단 종 아이콘의 알림 한 건. 대상(작업/버그/채널)은 종류에 따라 하나만 채워진다. */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  projectId: string;
  /** 행동한 사람. 마감 임박처럼 시스템이 만든 알림은 null이다. */
  actorName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  bugId: string | null;
  bugTitle: string | null;
  channelId: string | null;
  channelName: string | null;
  /** 새 빌드/빌드 연결 알림의 빌드와 그 이름(artifact·asset 파일명). */
  buildId: string | null;
  buildName: string | null;
  /** 댓글/메시지 본문 앞부분. */
  excerpt: string | null;
  /** 상태 변경이면 바뀐 상태, 마감 임박이면 마감일(YYYY-MM-DD). */
  detail: string | null;
  createdAt: string;
  isRead: boolean;
}
