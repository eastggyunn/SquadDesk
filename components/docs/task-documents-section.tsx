"use client";

import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { useDocumentTaskLinks, useDocuments } from "@/lib/hooks/use-documents";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { LinkSection } from "./link-section";

/** 작업 서랍의 「연결된 문서」 — 기획서·결정 기록을 이 작업에 묶고, 누르면 그 문서로 간다. */
export function TaskDocumentsSection({ taskId, projectId }: { taskId: string; projectId: string | null }) {
  const router = useRouter();
  const { id: userId } = useCurrentUser();
  const { documents } = useDocuments(projectId, userId);
  const { links, error, link, unlink } = useDocumentTaskLinks(projectId, userId);

  const linkedIds = new Set(links.filter((item) => item.taskId === taskId).map((item) => item.documentId));
  const toItem = (doc: (typeof documents)[number]) => ({ id: doc.id, title: doc.title });

  return (
    <LinkSection
      className="mt-8 border-t border-zinc-800 pt-6"
      title="연결된 문서"
      icon={<FileText className="h-4 w-4 text-zinc-500" />}
      linkLabel="문서 연결"
      emptyText="기획서나 결정 기록을 연결해 두면 작업에서 바로 열 수 있습니다."
      linked={documents.filter((doc) => linkedIds.has(doc.id)).map(toItem)}
      candidates={documents.filter((doc) => !linkedIds.has(doc.id)).map(toItem)}
      error={error}
      onOpen={(documentId) => router.push(`/docs?doc=${documentId}`)}
      onLink={(documentId) => void link({ documentId, taskId })}
      onUnlink={(documentId) => void unlink({ documentId, taskId })}
    />
  );
}
