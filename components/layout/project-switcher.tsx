"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { ChevronRight, House, Plus, RotateCcw, Settings } from "lucide-react";
import { getProjectColor } from "@/lib/project-color";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useProjectMutations } from "@/lib/supabase/hooks/use-project-mutations";
import { ErrorAlert } from "@/components/ui/error-alert";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { Tooltip } from "@/components/ui/tooltip";
import { ProjectFormModal } from "./project-form-modal";
import { DROPDOWN_SPRING, SPRING, dropdownRow } from "@/lib/motion";
import { HoverHighlight, useHoverTarget } from "@/components/ui/hover-highlight";


/**
 * 레일 맨 위 프로젝트 아이콘 — 누르면 옆으로 워크스페이스 홈·프로젝트 설정 바로가기, 프로젝트 전환·생성,
 * 보관된 프로젝트 복원 팝오버가 열린다. 이름 변경·보관은 프로젝트 설정 화면(/settings)에서 한다.
 * 모달은 팝오버 밖에 두어, 팝오버가 닫혀도(모달을 띄우며 닫는다) 모달 상태가 남는다. 복원 버튼은 그 프로젝트의
 * owner에게만 보인다 — 실제 차단은 RPC(restore_project 등)와 projects RLS가 한다.
 * 보관된 프로젝트는 활성 선택 목록에서 분리해 접이식 목록으로만 보여준다.
 */
export function ProjectSwitcher() {
  const { projects, archivedProjects, activeProject, setActiveProjectId } = useActiveProject();
  const { create, restore, error, isSubmitting, clearError } = useProjectMutations();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const projectHover = useHoverTarget();
  const triggerRef = useRef<HTMLButtonElement>(null);

  function openForm() {
    setIsOpen(false);
    clearError();
    setIsCreateOpen(true);
  }

  function closeForm() {
    clearError();
    setIsCreateOpen(false);
  }

  async function handleSubmit(name: string) {
    if (isSubmitting) return;
    if (await create(name)) closeForm();
  }

  return (
    <>
      <Tooltip label={activeProject ? `프로젝트 · ${activeProject.name}` : "프로젝트"}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((value) => !value)}
          aria-label={activeProject ? `프로젝트 전환 (현재 ${activeProject.name})` : "프로젝트 전환"}
          aria-expanded={isOpen}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-zinc-950 transition-transform duration-150 motion-control-press ${
            activeProject ? getProjectColor(activeProject.id) : "bg-rail-active text-rail-fg"
          }`}
        >
          {activeProject ? activeProject.name.slice(0, 1) : <Plus className="h-4 w-4" />}
        </button>
      </Tooltip>

      <AnchoredPopover
        open={isOpen}
        onClose={() => setIsOpen(false)}
        anchorRef={triggerRef}
        placement="right"
        widthClassName="w-64"
      >
        <div className="flex flex-col gap-0.5 border-b border-zinc-800 pb-2">
          <ShortcutLink href="/" icon={<House className="h-3.5 w-3.5" />} onNavigate={() => setIsOpen(false)}>
            워크스페이스 홈
          </ShortcutLink>
          {activeProject && (
            <ShortcutLink href="/settings" icon={<Settings className="h-3.5 w-3.5" />} onNavigate={() => setIsOpen(false)}>
              프로젝트 설정
            </ShortcutLink>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 pl-1">
          <span className="text-xs text-zinc-500">프로젝트</span>
          <IconButton label="새 프로젝트" onClick={openForm}>
            <Plus className="h-3.5 w-3.5" />
          </IconButton>
        </div>

        {projects.length > 0 ? (
          <ul className="mt-1.5 max-h-72 space-y-0.5 overflow-y-auto" aria-label="활성 프로젝트" {...projectHover.listProps}>
            {projects.map((project, index) => {
              const isActive = project.id === activeProject?.id;
              return (
                <motion.li key={project.id} {...dropdownRow(index)} className="relative" {...projectHover.itemProps(project.id)}>
                  {projectHover.hovered === project.id && !isActive && (
                    <HoverHighlight className="rounded-xl bg-surface-hover" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveProjectId(project.id);
                      setIsOpen(false);
                    }}
                    aria-current={isActive ? "true" : undefined}
                    className={`relative flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition-[background-color,color,box-shadow,transform] duration-150 motion-control-press ${
                      isActive
                        ? "bg-surface-raised font-medium text-zinc-50 shadow-raised"
                        : "text-zinc-300 hover:text-zinc-100"
                    }`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-[3px] ${getProjectColor(project.id)}`} />
                    <span className="truncate">{project.name}</span>
                  </button>
                </motion.li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 px-1 text-xs text-zinc-600">활성 프로젝트가 없습니다</p>
        )}

        {archivedProjects.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setShowArchived((value) => !value)}
              aria-expanded={showArchived}
              className="flex w-full items-center gap-1 rounded-md px-1 py-1 text-[11px] text-zinc-500 transition-colors hover:text-zinc-300"
            >
              <motion.span
                className="flex"
                initial={false}
                animate={{ rotate: showArchived ? 90 : 0 }}
                transition={DROPDOWN_SPRING.chevron}
              >
                <ChevronRight className="h-3 w-3" />
              </motion.span>
              보관됨 {archivedProjects.length}
            </button>

            <AnimatePresence initial={false}>
              {showArchived && (
                <motion.ul
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={SPRING.collapse}
                  className="overflow-hidden"
                >
                  {archivedProjects.map((project) => (
                    <li key={project.id} className="flex items-center gap-1 py-0.5">
                      <span className="min-w-0 flex-1 truncate text-xs text-zinc-500" title={project.name}>
                        {project.name}
                      </span>
                      {/* 역할은 프로젝트마다 다르다 — 그 프로젝트의 owner에게만 복원 버튼을 준다. */}
                      {project.role === "owner" && (
                        <IconButton label={`${project.name} 복원`} onClick={() => restore(project.id)}>
                          <RotateCcw className="h-3 w-3" />
                        </IconButton>
                      )}
                    </li>
                  ))}
                </motion.ul>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 생성 오류는 그 모달 안에서 보여준다 — 여기서는 복원 오류만 맡는다. */}
        {!isCreateOpen && <ErrorAlert message={error} className="mt-2 !px-2.5 !py-2 !text-xs" />}
      </AnchoredPopover>

      <ProjectFormModal
        open={isCreateOpen}
        mode="create"
        initialName=""
        // 중복 판정 범위는 DB 트리거와 같다 — "내가 속한 활성 프로젝트들".
        otherProjectNames={projects.map((project) => project.name)}
        submitError={error}
        isSubmitting={isSubmitting}
        onDirty={clearError}
        onSubmit={handleSubmit}
        onClose={closeForm}
      />
    </>
  );
}

function ShortcutLink({
  href,
  icon,
  onNavigate,
  children,
}: {
  href: string;
  icon: React.ReactNode;
  onNavigate: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-zinc-300 transition-[background-color,color,transform] duration-150 hover:bg-surface-hover hover:text-zinc-100 motion-control-press"
    >
      <span className="text-zinc-500">{icon}</span>
      {children}
    </Link>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded-md p-1.5 text-zinc-500 transition-[color,background-color,transform] duration-150 hover:bg-zinc-800 hover:text-zinc-200 motion-control-press"
    >
      {children}
    </button>
  );
}
