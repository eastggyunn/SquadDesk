"use client";

import { useBugMembers } from "./use-bug-members";
import { PersonalFilters } from "@/components/ui/personal-filters";
import { issuePresets, type IssueFilter } from "@/lib/personal-filters";
import { useEffect, useState } from "react";
import { useWorkEditor } from "@/lib/hooks/use-work-editor";
import { isOpenCriticalBug } from "@/lib/dashboard-metrics";
import { chatWorkDrafts, type ChatWorkDraft } from "@/lib/chat-work-draft";
import { useRouter, useSearchParams } from "next/navigation";
import { readyWork } from "@/lib/recovery/work";
import { getRecovery, type WorkEntry } from "@/lib/recovery/store";
import { Plus } from "lucide-react";
import type { Bug, BugStatus } from "@/lib/types";
import { useBugsStore } from "@/lib/store/bugs-store";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useSupabaseBugs } from "@/lib/supabase/hooks/use-supabase-bugs";
import { useBugFormActions } from "@/lib/hooks/use-bug-form-actions";
import { HydrationGate } from "@/components/ui/hydration-gate";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { BugTable } from "./bug-table";
import { BugToolbar, type SeverityFilter, type StatusFilter } from "./bug-toolbar";
import { BugFormDrawer } from "./bug-form-drawer";
import { BugFilterPanel } from "./bug-filter-panel";
import { SEVERITY_ORDER } from "./severity-badge";
import { primaryButton } from "@/components/ui/button-styles";
import { PageHeader } from "@/components/layout/page-header";

interface FormState {
  recovery?: WorkEntry;
  source?: ChatWorkDraft;
  mode: "create" | "edit";
  bug?: Bug;
}

export function BugBoard({ deepLinkBugId }: { deepLinkBugId: string | null }) {
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const { activeProject } = useActiveProject();
  const activeProjectId = supabaseMode ? (activeProject?.id ?? null) : null;

  // 두 데이터 소스 모두 항상 호출한다(Hooks 규칙) — 실제로 화면에 쓰이는 쪽만 아래에서 고른다.
  const mockBugs = useBugsStore((state) => state.bugs);
  const mockAddBug = useBugsStore((state) => state.addBug);
  const mockUpdateBug = useBugsStore((state) => state.updateBug);
  const mockDeleteBug = useBugsStore((state) => state.deleteBug);
  const mockSetBugStatus = useBugsStore((state) => state.setBugStatus);

  const supabaseBugs = useSupabaseBugs(activeProjectId, currentUser.id);
  const bugs = supabaseMode ? supabaseBugs.bugs : mockBugs;

  const { members, error: membersError } = useBugMembers(supabaseMode ? activeProjectId : null);
  const [assignee, setAssignee] = useState("ALL");
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [hideResolved, setHideResolved] = useState(false);
  const { discardDialog, formState, setFormState, submit, isDeleteConfirmOpen, setIsDeleteConfirmOpen, deleting, deleteError } = useWorkEditor<FormState>();

  // 알림에서 /bugs?bug=<id>로 들어오면 버그가 목록에 들어온 뒤 그 서랍을 한 번 열고 주소에서 지운다.
  const router = useRouter();
  const recover = useSearchParams().get("recover");
  useEffect(() => {
    if (!recover || !activeProjectId) return;
    const item = readyWork.get(recover);
    if (item?.kind !== "bug" || item.project !== activeProjectId || item.user !== currentUser.id || !getRecovery(recover)) return;
    const bug: Bug = { ...item.input, id: item.target ?? "", updatedAt: item.version,
      reporter: currentUser.assignee, createdAt: new Date(item.modified).toISOString() };
    if (setFormState({ mode: item.target ? "edit" : "create", bug, recovery: item })) {
      readyWork.delete(recover);
      router.replace("/bugs", { scroll: false });
    }
  }, [recover, activeProjectId, currentUser, router, setFormState]);
  const fromChat = useSearchParams().get("fromChat");
  useEffect(() => {
    if (!fromChat || (supabaseMode && !activeProjectId)) return;
    const source = chatWorkDrafts.get(fromChat);
    if (source && source.projectId === activeProjectId) setFormState({ mode: "create", source });
    chatWorkDrafts.delete(fromChat);
    router.replace("/bugs", { scroll: false });
  }, [fromChat, activeProjectId, supabaseMode, router]);
  useEffect(() => {
    if (!deepLinkBugId) return;
    const bug = bugs.find((candidate) => candidate.id === deepLinkBugId);
    if (!bug) return;
    setFormState({ mode: "edit", bug });
    router.replace("/bugs", { scroll: false });
  }, [deepLinkBugId, bugs, router]);

  const { handleFormSubmit, handleDeleteConfirmed } = useBugFormActions({
    supabaseMode,
    formState,
    currentUserAssignee: currentUser.assignee,
    supabaseSaveBug: supabaseBugs.saveBug,
    supabaseDeleteBug: supabaseBugs.deleteBug,
    mockAddBug,
    mockUpdateBug,
    mockDeleteBug,
  });

  function handleToggleStatus(bug: Bug) {
    const nextStatus: BugStatus = ["Resolved", "Closed"].includes(bug.status) ? "Open" : "Resolved";
    if (supabaseMode) supabaseBugs.setBugStatus(bug.id, nextStatus, bug.updatedAt);
    else mockSetBugStatus(bug.id, nextStatus);
  }

  const visibleBugs = bugs
    .filter((bug) => {
      const query = search.trim().toLowerCase();
      if (!query) return true;
      return bug.title.toLowerCase().includes(query) || bug.location.toLowerCase().includes(query);
    })
    .filter((bug) => severityFilter === "ALL" || bug.severity === severityFilter)
    .filter((bug) => statusFilter === "ALL" || bug.status === statusFilter)
    .filter((bug) => !hideResolved || !["Resolved", "Closed"].includes(bug.status))
    .filter(bug => assignee === "ALL" || (bug.assigneeId ?? "NONE") === (assignee === "me" && supabaseMode ? currentUser.id : assignee))
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const criticalCount = bugs.filter(isOpenCriticalBug).length;

  return (
    <HydrationGate>
    <div className="flex flex-col gap-4">
      <div className="mb-2">
        <PageHeader
          panelLabel="필터" title="버그 리포트"
          description={
            <>
              플레이 테스트 중 발견된 이슈를 등록하고 관리하세요
              {criticalCount > 0 && (
                <span className="ml-2 font-medium text-red-400">미해결 Blocker·High {criticalCount}건</span>
              )}
            </>
          }
          action={
            <button
              onClick={() => setFormState({ mode: "create" })}
              disabled={supabaseMode && !activeProjectId}
              className={primaryButton}
            >
              <Plus className="h-4 w-4" />
              새 버그<span className="max-md:hidden"> 리포트 작성</span>
            </button>
          }
        />
      </div>

      {supabaseMode && supabaseBugs.error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          {supabaseBugs.error}
        </p>
      )}

      <BugToolbar
        members={members}
        assignee={assignee}
        onAssigneeChange={setAssignee}
        search={search}
        onSearchChange={setSearch}
        hideResolved={hideResolved}
        onHideResolvedChange={setHideResolved}
      />

      <PersonalFilters<IssueFilter> screen="bugs" projectId={activeProjectId} owners={members.map(m => m.id)}
        presets={issuePresets} current={{owner:assignee === "ALL" ? "" : assignee === "NONE" ? "none" : assignee,
          unresolved:hideResolved, search, severity:severityFilter, status:statusFilter}}
        apply={f => {setAssignee(f.owner === "none" ? "NONE" : f.owner || "ALL"); setHideResolved(f.unresolved);
          setSearch(f.search); setSeverityFilter(f.severity); setStatusFilter(f.status);}} />
      <BugFilterPanel
        bugs={bugs}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        severityFilter={severityFilter}
        onSeverityFilterChange={setSeverityFilter}
      />

      {membersError && <p role="alert" className="text-sm text-rose-400">{membersError}</p>}
      {supabaseMode && supabaseBugs.isLoading && !bugs.length ? (
        <p role="status">버그를 불러오는 중입니다…</p>
      ) : (!supabaseBugs.error || bugs.length > 0) && (
        <BugTable
          bugs={visibleBugs}
          onSelectBug={(bug) => setFormState({ mode: "edit", bug })}
          onToggleStatus={handleToggleStatus}
        />
      )}

      <BugFormDrawer
        open={formState !== null}
        mode={formState?.mode ?? "create"}
        bug={formState?.bug}
        recovery={formState?.recovery}
        source={formState?.source}
        projectId={supabaseMode ? activeProjectId : undefined}
        onClose={() => setFormState(null)}
        onSubmit={(values) => submit(() => handleFormSubmit(values))}
        onRequestDelete={formState?.mode === "edit" && !formState.recovery ? () => setIsDeleteConfirmOpen(true) : undefined}
      />

      <DeleteConfirmModal {...discardDialog} />
      <DeleteConfirmModal
        open={isDeleteConfirmOpen}
        itemLabel="이 버그"
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isConfirming={deleting}
        error={deleteError}
        onConfirm={() => void submit(handleDeleteConfirmed, true)}
      />
    </div>
    </HydrationGate>
  );
}
