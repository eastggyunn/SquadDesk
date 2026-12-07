"use client";

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useSupabaseDocuments, type UseDocumentsResult } from "@/lib/supabase/hooks/use-supabase-documents";
import { useDocumentsStore } from "@/lib/store/documents-store";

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
