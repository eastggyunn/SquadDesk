import { KanbanBoard } from "@/components/kanban/board";

/** ?task=<id> — 알림에서 들어올 때 열어 둘 작업. */
export default async function KanbanPage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  return <KanbanBoard deepLinkTaskId={(await searchParams).task ?? null} />;
}
