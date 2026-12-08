"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, Archive, MoreHorizontal, Pencil, Plus, RotateCcw, Settings } from "lucide-react";
import type { ProjectSummary } from "@/lib/supabase/current-user";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useProjectMutations } from "@/lib/supabase/hooks/use-project-mutations";
import { getProjectColor } from "@/lib/project-color";
import { ITEM_FADE } from "@/lib/motion";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { ProjectFormModal } from "@/components/layout/project-form-modal";
import { PageHeader } from "@/components/layout/page-header";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { ErrorAlert } from "@/components/ui/error-alert";
import { primaryButton } from "@/components/ui/button-styles";

type CardAction = "settings" | "rename" | "archive" | "restore";

interface ProjectCardProps {
  id: string;
  name: string;
  meta: string;
  isActive?: boolean;
  archived?: boolean;
  /** 카드 메뉴에 보일 관리 동작. 비어 있으면 메뉴 버튼을 두지 않는다. */
  actions?: CardAction[];
  onOpen?: () => void;
  onAction?: (action: CardAction) => void;
}

const ACTION_META: Record<CardAction, { label: string; icon: ReactNode; danger?: boolean }> = {
  settings: { label: "프로젝트 설정", icon: <Settings className="h-3.5 w-3.5" /> },
  rename: { label: "이름 변경", icon: <Pencil className="h-3.5 w-3.5" /> },
  archive: { label: "보관", icon: <Archive className="h-3.5 w-3.5" />, danger: true },
  restore: { label: "복원", icon: <RotateCcw className="h-3.5 w-3.5" /> },
};

function ProjectCard({ id, name, meta, isActive, archived, actions = [], onOpen, onAction }: ProjectCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const body = (
    <>
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-semibold text-zinc-950 ${
          archived ? "bg-zinc-700" : getProjectColor(id)
        }`}
      >
        {name.slice(0, 1)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-zinc-100">{name}</span>
        <span className="mt-0.5 block truncate text-xs text-zinc-500">{meta}</span>
      </span>
    </>
  );

  return (
    <motion.li {...ITEM_FADE} className="relative">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={`group flex w-full items-center gap-3 rounded-2xl border bg-zinc-950/40 p-4 pr-12 text-left transition-[transform,border-color,background-color] duration-150 hover:border-zinc-600 hover:bg-zinc-900/60 motion-control-press ${
            isActive ? "border-zinc-600" : "border-zinc-800"
          }`}
        >
          {body}
          <ArrowRight className="h-4 w-4 shrink-0 text-zinc-600 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-zinc-300" />
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-800/60 p-4 pr-12">
          <span className="flex min-w-0 flex-1 items-center gap-3 opacity-70">{body}</span>
        </div>
      )}

      {actions.length > 0 && onAction && (
        <>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setIsMenuOpen((open) => !open)}
            aria-label={`${name} 관리`}
            aria-expanded={isMenuOpen}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 transition-[background-color,color,transform] duration-150 hover:bg-zinc-800 hover:text-zinc-200 motion-control-press"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          <AnchoredPopover
            open={isMenuOpen}
            onClose={() => setIsMenuOpen(false)}
            anchorRef={menuButtonRef}
            placement="bottom"
            align="end"
            widthClassName="w-44"
          >
            <ul className="flex flex-col gap-0.5">
              {actions.map((action) => {
                const { label, icon, danger } = ACTION_META[action];
                return (
                  <li key={action}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onAction(action);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-[background-color,color,transform] duration-150 hover:bg-surface-hover motion-control-press ${
                        danger ? "text-zinc-300 hover:text-red-400" : "text-zinc-300 hover:text-zinc-100"
                      }`}
                    >
                      <span className="text-zinc-500">{icon}</span>
                      {label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </AnchoredPopover>
        </>
      )}
    </motion.li>
  );
}

/**
 * 워크스페이스 홈(/) — 로그인하면 먼저 보이는 내 프로젝트 목록. 카드를 누르면 그 프로젝트로 들어가고,
 * 카드 메뉴(⋯)에서 설정·이름 변경·보관·복원을 한다. 이름 변경·보관·복원은 그 프로젝트의 owner에게만 보인다
 * (실제 차단은 RPC가 한다). 데모 모드에는 프로젝트가 하나뿐이라 그 카드 하나만 둔다.
 */
export function WorkspaceHome() {
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const router = useRouter();
  const { projects, archivedProjects, activeProject, setActiveProjectId } = useActiveProject();
  const { create, rename, archive, restore, error, isSubmitting, clearError } = useProjectMutations();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ProjectSummary | null>(null);

  function openProject(projectId: string, path = "/dashboard") {
    setActiveProjectId(projectId);
    router.push(path);
  }

  function handleAction(project: ProjectSummary, action: CardAction) {
    clearError();
    if (action === "settings") openProject(project.id, "/settings");
    else if (action === "rename") setRenameTarget(project);
    else if (action === "archive") setArchiveTarget(project);
    else restore(project.id);
  }

  async function handleFormSubmit(name: string) {
    if (isSubmitting) return;
    if (renameTarget) {
      if (await rename(renameTarget.id, name)) setRenameTarget(null);
      return;
    }
    // 새 프로젝트는 만들자마자 활성 프로젝트가 된다 — 바로 그 대시보드로 들어간다.
    if (await create(name)) {
      setIsCreateOpen(false);
      router.push("/dashboard");
    }
  }

  async function handleArchive() {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setArchiveTarget(null);
    await archive(target.id);
  }

  function closeForm() {
    clearError();
    setIsCreateOpen(false);
    setRenameTarget(null);
  }

  const greeting = currentUser.id ? `${currentUser.assignee.name}님의 워크스페이스` : "SquadDesk 워크스페이스";
  const isFormOpen = isCreateOpen || renameTarget !== null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={greeting}
        description="참여 중인 프로젝트를 고르거나 새로 만드세요"
        action={
          supabaseMode && currentUser.id ? (
            <button
              type="button"
              onClick={() => {
                clearError();
                setIsCreateOpen(true);
              }}
              className={primaryButton}
            >
              <Plus className="h-4 w-4" />
              새 프로젝트
            </button>
          ) : undefined
        }
      />

      {/* 보관·복원 오류(이름 변경·생성 오류는 그 모달 안에서 보인다). */}
      {!isFormOpen && <ErrorAlert message={error} />}

      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-medium text-zinc-500">
          프로젝트 <span className="text-zinc-600">{supabaseMode ? projects.length : 1}</span>
        </h2>
        {supabaseMode ? (
          projects.length > 0 ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
              {projects.map((project) => {
                const isOwner = project.role === "owner";
                return (
                  <ProjectCard
                    key={project.id}
                    id={project.id}
                    name={project.name}
                    meta={`${isOwner ? "owner" : "member"}${project.id === activeProject?.id ? " · 최근에 본 프로젝트" : ""}`}
                    isActive={project.id === activeProject?.id}
                    actions={isOwner ? ["settings", "rename", "archive"] : ["settings"]}
                    onOpen={() => openProject(project.id)}
                    onAction={(action) => handleAction(project, action)}
                  />
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-zinc-800 px-4 py-12 text-center">
              <p className="text-sm text-zinc-300">아직 참여 중인 프로젝트가 없어요</p>
              <p className="text-xs text-zinc-500">새 프로젝트를 만들거나, 초대 링크로 팀에 합류하세요.</p>
            </div>
          )
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            <ProjectCard id="demo" name="SquadDesk 데모" meta="데모 데이터" isActive onOpen={() => router.push("/dashboard")} />
          </ul>
        )}
      </section>

      {archivedProjects.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-1.5 text-xs font-medium text-zinc-500">
            <Archive className="h-3.5 w-3.5" />
            보관됨 <span className="text-zinc-600">{archivedProjects.length}</span>
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {archivedProjects.map((project) => (
              <ProjectCard
                key={project.id}
                id={project.id}
                name={project.name}
                meta={project.role === "owner" ? "읽기 전용 · 메뉴에서 복원" : "읽기 전용 · owner만 복원할 수 있어요"}
                archived
                actions={project.role === "owner" ? ["restore"] : []}
                onAction={(action) => handleAction(project, action)}
              />
            ))}
          </ul>
        </section>
      )}

      <ProjectFormModal
        open={isFormOpen}
        mode={renameTarget ? "rename" : "create"}
        initialName={renameTarget?.name ?? ""}
        // 중복 판정 범위는 DB 트리거와 같다 — 이름 변경 때는 자기 자신을 뺀다.
        otherProjectNames={projects.filter((project) => project.id !== renameTarget?.id).map((project) => project.name)}
        submitError={error}
        isSubmitting={isSubmitting}
        onDirty={clearError}
        onSubmit={handleFormSubmit}
        onClose={closeForm}
      />

      <DeleteConfirmModal
        open={archiveTarget !== null}
        tone="neutral"
        confirmLabel="보관"
        description={`'${archiveTarget?.name ?? ""}' 프로젝트를 보관하시겠습니까?`}
        helperText="작업·버그·채팅·첨부 파일은 그대로 남고, 보관 중에는 읽기 전용이 됩니다. owner가 언제든 복원할 수 있습니다."
        onCancel={() => setArchiveTarget(null)}
        onConfirm={handleArchive}
      />
    </div>
  );
}
