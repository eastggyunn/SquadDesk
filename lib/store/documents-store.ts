"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DocumentTaskLink, ProjectDocument } from "@/lib/types";
import { DOCUMENT_TEMPLATES, sameDocumentTaskLink as sameLink } from "@/lib/documents";
import { withoutDocument } from "@/lib/supabase/hooks/use-supabase-documents";

export const DOCUMENTS_STORE_KEY = "squaddesk-documents";

export type DocumentDraft = Pick<ProjectDocument, "parentId" | "kind" | "title" | "body">;

const SAMPLE_TIME = "2026-10-01T09:00:00.000Z";

/** 템플릿마다 예시 문서 하나 — 회의록·결정 기록은 기획서 아래 하위 문서로 둬서 트리가 보이게. */
const MOCK_DOCUMENTS: ProjectDocument[] = [
  { id: "doc-gdd", parentId: null, kind: "page" as const, title: "게임 기획서", body: "# 게임 기획서\n\n던전을 탐험하는 **로그라이트 RPG**입니다.\n\n- 장르: 액션 로그라이트\n- 플랫폼: PC\n" },
  ...DOCUMENT_TEMPLATES.filter((template) => template.kind !== "page").map((template) => ({
    id: `doc-${template.kind}`,
    parentId: template.kind === "decision" || template.kind === "meeting" ? "doc-gdd" : null,
    kind: template.kind,
    title: `${template.label} 예시`,
    body: template.body,
  })),
].map((doc) => ({ ...doc, authorId: null, createdAt: SAMPLE_TIME, updatedAt: SAMPLE_TIME }));

/** 데모 연결 예시 — 플레이테스트 리포트 ↔ 첫 작업. */
const MOCK_LINKS: DocumentTaskLink[] = [{ documentId: "doc-playtest", taskId: "task-1" }];

interface DocumentsState {
  documents: ProjectDocument[];
  links: DocumentTaskLink[];
  addDocument: (draft: DocumentDraft) => ProjectDocument;
  updateDocument: (documentId: string, content: Pick<ProjectDocument, "title" | "body">) => ProjectDocument | null;
  removeDocument: (documentId: string) => void;
  link: (link: DocumentTaskLink) => void;
  unlink: (link: DocumentTaskLink) => void;
}

/** Supabase 미설정(로컬 데모) 모드의 문서 목록. */
export const useDocumentsStore = create<DocumentsState>()(
  persist(
    (set, get) => ({
      documents: MOCK_DOCUMENTS,
      links: MOCK_LINKS,

      addDocument: (draft) => {
        const now = new Date().toISOString();
        const document: ProjectDocument = { id: crypto.randomUUID(), authorId: null, createdAt: now, updatedAt: now, ...draft };
        set((state) => ({ documents: [...state.documents, document] }));
        return document;
      },

      updateDocument: (documentId, content) => {
        const current = get().documents.find((doc) => doc.id === documentId);
        if (!current) return null;
        const document = { ...current, ...content, updatedAt: new Date().toISOString() };
        set((state) => ({ documents: state.documents.map((doc) => (doc.id === documentId ? document : doc)) }));
        return document;
      },

      removeDocument: (documentId) =>
        set((state) => ({
          documents: withoutDocument(state.documents, documentId),
          links: state.links.filter((item) => item.documentId !== documentId),
        })),

      link: (target) =>
        set((state) => (state.links.some((item) => sameLink(item, target)) ? state : { links: [...state.links, target] })),

      unlink: (target) => set((state) => ({ links: state.links.filter((item) => !sameLink(item, target)) })),
    }),
    { name: DOCUMENTS_STORE_KEY }
  )
);
