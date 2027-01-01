"use client";

import { PROJECT_NAME_MAX_LENGTH, validateProjectName } from "@/lib/supabase/repositories/projects";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, FolderTree, Package, Users } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useProjectMutations } from "@/lib/supabase/hooks/use-project-mutations";
import { getProjectColor } from "@/lib/project-color";
import { PageHeader } from "@/components/layout/page-header";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { ErrorAlert } from "@/components/ui/error-alert";
import { primaryButton, secondaryButton } from "@/components/ui/button-styles";

const SHORTCUTS = [
  { href: "/members", label: "팀 멤버", description: "팀원 초대와 역할 관리", icon: Users },
  { href: "/domains", label: "업무 영역", description: "기획·아트·프로그래밍 같은 작업 분류", icon: FolderTree },
  { href: "/builds", label: "빌드 연동", description: "GitHub 저장소 연결과 CI 빌드", icon: Package },
] as const;

function Card({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/40 p-5">
      <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
      <p className="mt-0.5 text-xs text-zinc-500">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** 프로젝트 설정(/settings) — 레일 맨 위 프로젝트 아이콘 메뉴에서 들어온다. 이름 변경·보관은 소유자만. */
export function ProjectSettingsView() {
  const supabaseMode = isSupabaseConfigured();
  const router = useRouter();
  const { activeProject, projects } = useActiveProject();
  const { rename, archive, error, isSubmitting, clearError } = useProjectMutations();
  const [name, setName] = useState(activeProject?.name ?? "");
  const [isArchiveConfirmOpen, setIsArchiveConfirmOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  if (!supabaseMode || !activeProject) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="프로젝트 설정" description="프로젝트 이름·멤버·연동을 관리하세요" />
        <p className="rounded-2xl border border-zinc-800 px-4 py-10 text-center text-sm text-zinc-500">
          {supabaseMode ? "선택된 프로젝트가 없어요. " : "데모 모드에서는 프로젝트 설정을 바꿀 수 없어요. "}
          <Link href="/" className="text-cyan-400 hover:underline">
            워크스페이스 홈으로
          </Link>
        </p>
      </div>
    );
  }

  const isOwner = activeProject.role === "owner";
  const trimmedName = name.trim();
  const nameError = validateProjectName(name, projects.filter(p => p.id !== activeProject.id).map(p => p.name));

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject || !trimmedName || Boolean(nameError) || isSubmitting) return;
    setSaved(await rename(activeProject.id, trimmedName));
  }

  async function handleArchive() {
    if (!activeProject) return;
    setIsArchiveConfirmOpen(false);
    // 보관하면 활성 목록에서 빠진다 — 다른 프로젝트를 고를 수 있게 홈으로 돌아간다.
    if (await archive(activeProject.id)) router.push("/");
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="프로젝트 설정" description="프로젝트 이름·멤버·연동을 관리하세요" />

      <div className="flex items-center gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/40 p-5">
        <span
          className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-2xl font-semibold text-zinc-950 ${getProjectColor(
            activeProject.id
          )}`}
        >
          {activeProject.name.slice(0, 1)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-zinc-50">{activeProject.name}</p>
          <p className="text-xs text-zinc-500">내 역할 · {isOwner ? "소유자" : "멤버"}</p>
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-6">
          <Card title="일반" description="프로젝트 이름은 레일 아이콘과 홈 카드에 쓰여요.">
            <form onSubmit={handleRename} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="flex-1 text-xs font-medium text-zinc-400">
                프로젝트 이름
                <input
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setSaved(false);
                    clearError();
                  }}
                  disabled={!isOwner}
                  maxLength={PROJECT_NAME_MAX_LENGTH}
                  className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                />
              </label>
              {isOwner && (
                <button
                  type="submit"
                  disabled={!trimmedName || trimmedName === activeProject.name || Boolean(nameError) || isSubmitting}
                  className={primaryButton}
                >
                  {isSubmitting ? "저장 중..." : "저장"}
                </button>
              )}
            </form>
            {nameError && <p className="mt-2 text-xs text-red-400">{nameError}</p>}
            {saved && <p className="mt-2 text-xs text-emerald-400">이름을 바꿨어요.</p>}
            {!isOwner && <p className="mt-2 text-xs text-zinc-500">이름은 소유자만 바꿀 수 있어요.</p>}
            <ErrorAlert message={error} className="mt-3" />
          </Card>

          {isOwner && (
            <Card title="보관" description="보관하면 읽기 전용이 되고 프로젝트 목록에서 빠져요. 언제든 복원할 수 있어요.">
              <button type="button" onClick={() => setIsArchiveConfirmOpen(true)} className={secondaryButton}>
                프로젝트 보관
              </button>
            </Card>
          )}
        </div>

        <Card title="바로가기" description="프로젝트 운영에 필요한 화면이에요.">
          <ul className="flex flex-col gap-1">
            {SHORTCUTS.map(({ href, label, description, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="group flex items-center gap-3 rounded-xl px-2 py-2.5 transition-[background-color,transform] duration-150 hover:bg-zinc-800/60 motion-control-press"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-800">
                    <Icon className="h-4 w-4 text-zinc-300" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-zinc-100">{label}</span>
                    <span className="block truncate text-xs text-zinc-500">{description}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-zinc-600 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-zinc-300" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <DeleteConfirmModal
        open={isArchiveConfirmOpen}
        tone="neutral"
        confirmLabel="보관"
        description={`'${activeProject.name}' 프로젝트를 보관하시겠습니까?`}
        helperText="작업·버그·채팅·첨부 파일은 그대로 남고, 보관 중에는 읽기 전용이 됩니다. 소유자가 언제든 복원할 수 있습니다."
        onCancel={() => setIsArchiveConfirmOpen(false)}
        onConfirm={handleArchive}
      />
    </div>
  );
}
