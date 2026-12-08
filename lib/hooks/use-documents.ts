"use client";

import { useMemo } from "react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { LinkableTask } from "@/lib/supabase/repositories/builds";
import { useLinkableTasks } from "@/lib/supabase/hooks/use-linkable-tasks";
import {
  useSupabaseDocumentTaskLinks,
  type UseDocumentTaskLinksResult,
} from "@/lib/supabase/hooks/use-supabase-document-task-links";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useSupabaseDocuments, type UseDocumentsResult } from "@/lib/supabase/hooks/use-supabase-documents";
import { useDocumentsStore } from "@/lib/store/documents-store";

async function loadMockDocument(documentId: string) {
  const document = useDocumentsStore.getState().documents.find(({ id }) => id === documentId);
  if (!document) throw new Error("문서가 삭제되었습니다.");
  return document;
}

/** 화면이 모드(Supabase / 로컬 데모)를 신경 쓰지 않도록 같은 모양으로 감싼 문서 훅. */
export function useDocuments(projectId: string | null, userId: string | null): UseDocumentsResult {
  const supabaseMode = isSupabaseConfigured();
  const remote = useSupabaseDocuments(supabaseMode ? projectId : null, userId);
  const mock = useDocumentsStore();

  if (supabaseMode) return remote;

  return {
    documents: mock.documents,
    isLoading: false,
    error: null,
    loadDocument: loadMockDocument,
    addDocument: async (input) => mock.addDocument(input),
    saveDocument: async (documentId, input) => {
      const document = mock.updateDocument(documentId, input);
      return document ? { status: "saved", document } : { status: "conflict", latest: null };
    },
    removeDocument: async (documentId) => {
      mock.removeDocument(documentId);
      return true;
    },
  };
}

/** 문서 ↔ 작업 연결(모드 무관). */
export function useDocumentTaskLinks(projectId: string | null, userId: string | null): UseDocumentTaskLinksResult {
  const supabaseMode = isSupabaseConfigured();
  const remote = useSupabaseDocumentTaskLinks(supabaseMode ? projectId : null, userId);
  const links = useDocumentsStore((state) => state.links);
  const link = useDocumentsStore((state) => state.link);
  const unlink = useDocumentsStore((state) => state.unlink);
  if (supabaseMode) return remote;
  return { links, error: null, link: async (target) => link(target), unlink: async (target) => unlink(target) };
}

/** 연결 선택지·배지용 작업(id·제목·상태, 모드 무관). */
export function useTaskOptions(projectId: string | null): LinkableTask[] {
  const supabaseMode = isSupabaseConfigured();
  const remote = useLinkableTasks(supabaseMode ? projectId : null);
  const mockTasks = useTasksStore((state) => state.tasks);
  const mock = useMemo(() => mockTasks.map(({ id, title, status }) => ({ id, title, status })), [mockTasks]);
  return supabaseMode ? remote : mock;
}
