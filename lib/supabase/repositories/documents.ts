import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentKind, DocumentListItem, DocumentTaskLink, ProjectDocument } from "@/lib/types";
import type { Database } from "../schema";
import { mapDocumentRowToDocument } from "../mappers";

type Client = SupabaseClient<Database>;

export interface DocumentCreateInput {
  parentId: string | null;
  kind: DocumentKind;
  title: string;
  body: string;
}

export interface DocumentContentInput {
  title: string;
  body: string;
}

/** 저장하려던 사이 다른 사람이 먼저 고친 경우. 화면이 최신 내용과 내 내용 중 고르게 한다. */
export class DocumentConflictError extends Error {
  constructor(readonly latest: ProjectDocument | null) {
    super(latest ? "다른 사람이 먼저 이 문서를 고쳤습니다." : "문서가 삭제되었습니다.");
  }
}

export async function listDocuments(supabase: Client, projectId: string): Promise<DocumentListItem[]> {
  const documents: DocumentListItem[] = [];
  const pageSize = 200;
  let afterId: string | undefined;
  for (;;) {
    let query = supabase.from("documents").select("id,parent_id,kind,title")
      .eq("project_id", projectId).order("id").limit(pageSize);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query;
    if (error) throw error;
    documents.push(...data.map(({ id, parent_id, kind, title }) => ({ id, parentId: parent_id, kind, title })));
    if (data.length < pageSize) return documents;
    afterId = data[data.length - 1].id;
  }
}

export async function getDocument(supabase: Client, projectId: string, documentId: string): Promise<ProjectDocument> {
  const { data, error } = await supabase.from("documents").select("*").eq("project_id", projectId).eq("id", documentId).single();
  if (error) throw error;
  return mapDocumentRowToDocument(data);
}

export async function createDocument(
  supabase: Client,
  projectId: string,
  authorId: string,
  input: DocumentCreateInput
): Promise<ProjectDocument> {
  const { data, error } = await supabase
    .from("documents")
    .insert({ project_id: projectId, author_id: authorId, parent_id: input.parentId, kind: input.kind, title: input.title, body: input.body })
    .select("*")
    .single();
  if (error) throw error;
  return mapDocumentRowToDocument(data);
}

/**
 * 낙관적 잠금 저장 — 내가 마지막으로 본 updated_at과 같을 때만 고친다.
 * 0행이 바뀌었으면 그 사이 누가 먼저 고친(또는 지운) 것이므로 최신 행을 담아 DocumentConflictError를 던진다.
 * force면 확인 없이 덮어쓴다(충돌 안내에서 「내 내용으로 저장」을 고른 경우).
 */
export async function updateDocumentContent(
  supabase: Client,
  projectId: string,
  documentId: string,
  input: DocumentContentInput,
  expectedUpdatedAt: string,
  force = false
): Promise<ProjectDocument> {
  let query = supabase.from("documents").update({ title: input.title, body: input.body })
    .eq("project_id", projectId).eq("id", documentId);
  if (!force) query = query.eq("updated_at", expectedUpdatedAt);
  const { data, error } = await query.select("*").maybeSingle();
  if (error) throw error;
  if (data) return mapDocumentRowToDocument(data);

  const latest = await supabase.from("documents").select("*").eq("project_id", projectId).eq("id", documentId).maybeSingle();
  if (latest.error) throw latest.error;
  throw new DocumentConflictError(latest.data ? mapDocumentRowToDocument(latest.data) : null);
}

/** 하위 문서는 DB의 on delete set null로 최상위 문서가 된다. */
export async function deleteDocument(supabase: Client, projectId: string, documentId: string): Promise<void> {
  const { error } = await supabase.from("documents").delete()
    .eq("project_id", projectId).eq("id", documentId).select("id").single();
  if (error) throw error;
}

export async function listDocumentTaskLinks(supabase: Client, projectId: string): Promise<DocumentTaskLink[]> {
  const { data, error } = await supabase
    .from("document_task_links")
    .select("document_id, task_id")
    .eq("project_id", projectId)
    .order("created_at");
  if (error) throw error;
  return (data ?? []).map((row) => ({ documentId: row.document_id, taskId: row.task_id }));
}

export async function linkDocumentTask(
  supabase: Client,
  projectId: string,
  userId: string,
  link: DocumentTaskLink
): Promise<void> {
  const { error } = await supabase
    .from("document_task_links")
    .insert({ project_id: projectId, linked_by: userId, document_id: link.documentId, task_id: link.taskId });
  // 이미 연결돼 있으면(23505) 원하는 상태 그대로이므로 성공으로 본다.
  if (error && error.code !== "23505") throw error;
}

export async function unlinkDocumentTask(supabase: Client, link: DocumentTaskLink): Promise<void> {
  const { error } = await supabase
    .from("document_task_links")
    .delete()
    .eq("document_id", link.documentId)
    .eq("task_id", link.taskId);
  if (error) throw error;
}
