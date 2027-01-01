"use client";

import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, Trash2 } from "lucide-react";
import type { JobRole } from "@/lib/supabase/schema";
import { JOB_ROLES, JOB_ROLE_LABELS } from "@/lib/job-roles";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { AVATAR_MAX_BYTES, updateMyProfile, uploadAvatar } from "@/lib/supabase/repositories/users";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { NotificationSettings } from "@/components/layout/notification-settings";
import { primaryButton, toggleChip } from "@/components/ui/button-styles";
import { UserAvatar } from "./user-avatar";

const STATUS_MAX = 80;
const FIELD_CLASSNAME =
  "mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-500 focus:outline-none disabled:opacity-60";

function Card({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/40 p-5">
      <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
      <p className="mt-0.5 text-xs text-zinc-500">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** 내 프로필 — 사진·표시 이름·직군·상태 메시지 저장, 알림 설정. */
export function ProfileView() {
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const router = useRouter();
  const canEdit = supabaseMode && Boolean(currentUser.id);

  const [name, setName] = useState(currentUser.assignee.name);
  const [jobRoles, setJobRoles] = useState<JobRole[]>(currentUser.profile.jobRoles);
  const [statusMessage, setStatusMessage] = useState(currentUser.profile.statusMessage ?? "");
  const [avatarUrl, setAvatarUrl] = useState(currentUser.profile.avatarUrl);
  const [avatarPath, setAvatarPath] = useState(currentUser.profile.avatarPath);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const trimmedName = name.trim();
  const isDirty =
    trimmedName !== currentUser.assignee.name ||
    jobRoles.join() !== currentUser.profile.jobRoles.join() ||
    statusMessage.trim() !== (currentUser.profile.statusMessage ?? "") ||
    avatarPath !== currentUser.profile.avatarPath;

  function toggleRole(role: JobRole) {
    // 표시 순서는 늘 JOB_ROLES 순서로 맞춘다 — 첫 직군이 대표 직군(assignee.role)이 된다.
    setJobRoles((prev) => JOB_ROLES.filter((item) => (item === role ? !prev.includes(role) : prev.includes(item))));
  }

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !currentUser.id) return;
    if (file.size > AVATAR_MAX_BYTES) {
      setMessage({ tone: "error", text: "사진은 2MB 이하만 올릴 수 있어요." });
      return;
    }
    setIsUploading(true);
    setMessage(null);
    try {
      const avatar = await uploadAvatar(getBrowserSupabaseClient(), currentUser.id, file);
      setAvatarUrl(avatar.url);
      setAvatarPath(avatar.path);
    } catch {
      setMessage({ tone: "error", text: "사진을 올리지 못했어요. PNG·JPG·WEBP·GIF인지 확인해 주세요." });
    } finally {
      setIsUploading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentUser.id || !trimmedName || isUploading || isSaving) return;
    setIsSaving(true);
    setMessage(null);
    try {
      await updateMyProfile(getBrowserSupabaseClient(), currentUser.id, {
        name: trimmedName,
        jobRoles,
        statusMessage: statusMessage.trim() || null,
        avatarPath,
        previousAvatarPath: currentUser.profile.avatarPath,
      });
      setMessage({ tone: "ok", text: "저장했어요." });
      // 이름·사진은 서버 레이아웃이 내려 주는 값이라 새로 받아 와야 레일·멤버 화면에 반영된다.
      router.refresh();
    } catch {
      setMessage({ tone: "error", text: "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <form onSubmit={handleSubmit}>
        <Card title="프로필" description="이름·직군·상태 메시지는 팀원이 볼 수 있고, 사진은 본인에게 표시돼요.">
          {!canEdit && (
            <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
              데모 모드에서는 프로필을 저장할 수 없어요.
            </p>
          )}

          <div className="flex items-center gap-4">
            <UserAvatar name={trimmedName || "?"} avatarUrl={avatarPath === currentUser.profile.avatarPath ? currentUser.profile.avatarUrl : avatarUrl} className="h-20 w-20 text-2xl" />
            <div className="flex flex-col gap-1.5">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={!canEdit || isUploading || isSaving}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-[transform,background-color] duration-150 hover:bg-zinc-800 motion-control-press disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {isUploading ? "올리는 중..." : "사진 바꾸기"}
                </button>
                {avatarPath && (
                  <button
                    type="button"
                    disabled={!canEdit || isUploading || isSaving}
                    onClick={() => { setAvatarPath(null); setAvatarUrl(null); }}
                    title="사진 지우기"
                    className="rounded-lg border border-zinc-800 px-2 text-zinc-500 transition-[transform,color] duration-150 hover:text-red-400 motion-control-press"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-zinc-600">PNG·JPG·WEBP·GIF, 2MB 이하</p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleAvatarChange}
              className="hidden"
            />
          </div>

          <label className="mt-5 block text-xs font-medium text-zinc-400">
            표시 이름
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={!canEdit}
              maxLength={40}
              className={FIELD_CLASSNAME}
            />
          </label>

          <fieldset className="mt-4">
            <legend className="text-xs font-medium text-zinc-400">직군 · 여러 개 고를 수 있어요(첫 번째가 대표)</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {JOB_ROLES.map((role) => {
                const selected = jobRoles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={selected}
                    disabled={!canEdit}
                    onClick={() => toggleRole(role)}
                    className={`flex items-center gap-1 ${toggleChip(selected)}`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                    {JOB_ROLE_LABELS[role]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="mt-4 block text-xs font-medium text-zinc-400">
            상태 메시지
            <input
              value={statusMessage}
              onChange={(event) => setStatusMessage(event.target.value.slice(0, STATUS_MAX))}
              disabled={!canEdit}
              placeholder="예: 이번 주는 보스 패턴 작업 중"
              className={FIELD_CLASSNAME}
            />
            <span className="mt-1 block text-right text-[11px] text-zinc-600">
              {statusMessage.length}/{STATUS_MAX}
            </span>
          </label>

          <div className="mt-4 flex items-center justify-end gap-3">
            {message && (
              <span className={`text-xs ${message.tone === "ok" ? "text-emerald-400" : "text-red-400"}`}>
                {message.text}
              </span>
            )}
            <button type="submit" disabled={!canEdit || !trimmedName || !isDirty || isUploading || isSaving} className={primaryButton}>
              {isSaving ? "저장 중..." : "저장"}
            </button>
          </div>
        </Card>
      </form>

      <Card title="알림" description="어떤 알림을 앱과 메일로 받을지 정해요.">
        {canEdit && currentUser.id ? (
          <NotificationSettings userId={currentUser.id} />
        ) : (
          <p className="text-xs text-zinc-500">로그인하면 알림 설정을 바꿀 수 있어요.</p>
        )}
      </Card>
    </div>
  );
}
