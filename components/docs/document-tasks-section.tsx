"use client";

import { useRouter } from "next/navigation";
import { KanbanSquare } from "lucide-react";
import { useDocumentTaskLinks, useTaskOptions } from "@/lib/hooks/use-documents";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { StatusBadge } from "@/components/schedule/status-badge";
import { LinkSection } from "./link-section";

/** 문서 화면의 「연결된 작업」 — 상태 배지와 함께 보이고, 누르면 칸반에서 그 작업 서랍을 연다. */
export function DocumentTasksSection({ documentId, projectId }: { documentId: string; projectId: string | null }) {
  const router = useRouter();
  const { id: userId } = useCurrentUser();
  const { tasks, error: taskError } = useTaskOptions(projectId);
  const { links, error, link, unlink } = useDocumentTaskLinks(projectId, userId);

  const linkedIds = new Set(links.filter((item) => item.documentId === documentId).map((item) => item.taskId));
  const toItem = (task: (typeof tasks)[number]) => ({
    id: task.id,
    title: task.title,
    badge: <StatusBadge status={task.status} />,
  });

  return (
    <LinkSection
      title="연결된 작업"
      icon={<KanbanSquare className="h-4 w-4 text-zinc-500" />}
      linkLabel="작업 연결"
      emptyText="이 문서와 관련된 작업을 연결하면 진행 상태를 여기서 볼 수 있습니다."
      linked={tasks.filter((task) => linkedIds.has(task.id)).map(toItem)}
      candidates={tasks.filter((task) => !linkedIds.has(task.id)).map(toItem)}
      error={error ?? taskError ?? null}
      onOpen={(taskId) => router.push(`/kanban?task=${taskId}`)}
      onLink={(taskId) => void link({ documentId, taskId })}
      onUnlink={(taskId) => void unlink({ documentId, taskId })}
    />
  );
}
