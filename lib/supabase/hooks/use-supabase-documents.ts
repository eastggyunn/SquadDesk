"use client";

import { useCallback, useEffect, useState } from "react";
import type { DocumentListItem, ProjectDocument } from "@/lib/types";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { useLatestRequest } from "@/lib/supabase/hooks/use-latest-request";
import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
import * as documentsRepo from "@/lib/supabase/repositories/documents";

export type DocumentSaveResult =
  | { status: "saved"; document: ProjectDocument }
  /** latest가 null이면 그 사이 문서가 지워졌다. */
  | { status: "conflict"; latest: ProjectDocument | null }
  | { status: "error"; message: string };

export interface UseDocumentsResult {
  documents: DocumentListItem[];
  loadDocument: (documentId: string, signal: AbortSignal) => Promise<ProjectDocument>;
  isLoading: boolean;
  error: string | null;
  addDocument: (input: documentsRepo.DocumentCreateInput) => Promise<ProjectDocument | null>;
  saveDocument: (
    documentId: string,
    input: documentsRepo.DocumentContentInput,
    expectedUpdatedAt: string,
    force?: boolean
  ) => Promise<DocumentSaveResult>;
  removeDocument: (documentId: string, updatedAt: string) => Promise<boolean>;
}

const documentsCache = createProjectCache<DocumentListItem[]>();

/** 지운 문서의 하위 문서는 최상위로(DB on delete set null과 같게). */
export function withoutDocument<T extends DocumentListItem>(documents: T[], documentId: string): T[] {
  return documents
    .filter((doc) => doc.id !== documentId)
    .map((doc) => (doc.parentId === documentId ? { ...doc, parentId: null } : doc));
}

/** 활성 프로젝트의 문서 목록 + 생성·저장·삭제. projectId가 없으면 아무 것도 조회/쓰기하지 않는다. */
export function useSupabaseDocuments(projectId: string | null, userId: string | null): UseDocumentsResult {
  const [documents, setDocuments] = useState<DocumentListItem[]>(() =>
    projectId ? (documentsCache.get(projectId) ?? []) : []
  );
  const [isLoading, setIsLoading] = useState(() => !!projectId && !documentsCache.has(projectId));
  const [error, setError] = useState<string | null>(null);
  const beginRequest = useLatestRequest();

  const commit = useCallback(
    (update: (prev: DocumentListItem[]) => DocumentListItem[]) =>
      setDocuments((prev) => {
        const next = update(prev);
        if (projectId) documentsCache.set(projectId, next);
        return next;
      }),
    [projectId]
  );

  const refetch = useCallback(async () => {
    const { isCurrent, signal } = beginRequest();
    if (!projectId) {
      setDocuments([]);
      setIsLoading(false);
      return;
    }
    const cached = documentsCache.get(projectId);
    setDocuments(cached ?? []);
    setIsLoading(!cached);
    try {
      const rows = await documentsRepo.listDocuments(withAbortSignal(getBrowserSupabaseClient(), signal), projectId);
      if (!isCurrent()) return;
      documentsCache.set(projectId, rows);
      setDocuments(rows);
    } catch (err) {
      if (isCurrent()) setError(err instanceof Error ? err.message : "문서를 불러오지 못했습니다.");
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [projectId, beginRequest]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const loadDocument = useCallback((documentId: string, signal: AbortSignal) => {
    if (!projectId) return Promise.reject(new Error("활성 프로젝트를 확인해주세요."));
    return documentsRepo.getDocument(withAbortSignal(getBrowserSupabaseClient(), signal), projectId, documentId);
  }, [projectId]);

  async function addDocument(input: documentsRepo.DocumentCreateInput) {
    if (!projectId || !userId) return null;
    setError(null);
    try {
      const document = await documentsRepo.createDocument(getBrowserSupabaseClient(), projectId, userId, input);
      const { id, parentId, kind, title } = document;
      commit((prev) => [...prev, { id, parentId, kind, title }]);
      return document;
    } catch (err) {
      setError(err instanceof Error ? err.message : "문서를 만들지 못했습니다.");
      return null;
    }
  }

  async function saveDocument(
    documentId: string,
    input: documentsRepo.DocumentContentInput,
    expectedUpdatedAt: string
  ): Promise<DocumentSaveResult> {
    if (!projectId) return { status: "error", message: "활성 프로젝트를 확인해주세요." };
    try {
      const document = await documentsRepo.updateDocumentContent(
        getBrowserSupabaseClient(),
        projectId,
        documentId,
        input,
        expectedUpdatedAt
      );
      commit((prev) => prev.map((doc) => (doc.id === documentId ? { ...doc, title: document.title } : doc)));
      return { status: "saved", document };
    } catch (err) {
      if (err instanceof documentsRepo.DocumentConflictError) {
        const { latest } = err;
        if (latest) commit((prev) => prev.map((doc) => (doc.id === documentId ? { ...doc, title: latest.title } : doc)));
        return { status: "conflict", latest };
      }
      return { status: "error", message: err instanceof Error ? err.message : "문서를 저장하지 못했습니다." };
    }
  }

  async function removeDocument(documentId: string, updatedAt: string) {
    if (!projectId) return false;
    setError(null);
    try {
      await documentsRepo.deleteDocument(getBrowserSupabaseClient(), projectId, documentId, updatedAt);
      commit((prev) => withoutDocument(prev, documentId));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "문서를 삭제하지 못했습니다.");
      return false;
    }
  }

  return { documents, isLoading, error, loadDocument, addDocument, saveDocument, removeDocument };
}
