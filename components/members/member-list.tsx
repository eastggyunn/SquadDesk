"use client";

import { Trash2 } from "lucide-react";
import type { ProjectMemberDetailRow, ProjectMemberRole } from "@/lib/supabase/schema";
import { getAvatarColor } from "@/lib/avatar-color";
import { Select } from "@/components/ui/select";

export const ROLE_OPTIONS: { value: ProjectMemberRole; label: string }[] = [
  { value: "member", label: "멤버" },
  { value: "owner", label: "소유자" },
];

interface MemberListProps {
  members: ProjectMemberDetailRow[];
  isOwner: boolean;
  currentUserId: string | null;
  onChangeRole: (userId: string, role: ProjectMemberRole) => void;
  onRemove: (member: ProjectMemberDetailRow) => void;
}

export function MemberList({ members, isOwner, currentUserId, onChangeRole, onRemove }: MemberListProps) {
  // 마지막 소유자는 강등/제거할 수 없다(DB 트리거가 최종 방어선이고, 여기서는 미리 비활성화한다).
  const ownerCount = members.filter((member) => member.role === "owner").length;

  if (members.length === 0) {
    return <p className="py-6 text-center text-sm text-zinc-600">멤버가 없습니다.</p>;
  }

  return (
    // 카드 그리드 — 열 너비가 220px 이상 남는 만큼 열이 늘어난다(오른쪽 초대 열이 있어도 알맞게 맞춰진다).
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
      {members.map((member) => {
        const isLastOwner = member.role === "owner" && ownerCount <= 1;
        const isMe = member.user_id === currentUserId;

        return (
          <li
            key={member.user_id}
            className={`flex flex-col gap-4 rounded-2xl border bg-zinc-950/40 p-4 ${
              isMe ? "border-zinc-600" : "border-zinc-800"
            } ${member.deactivated_at ? "opacity-60" : ""}`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-medium ${getAvatarColor(
                  member.name
                )}`}
              >
                {member.name.slice(0, 1)}
              </span>

              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium text-zinc-100">
                  <span className="truncate">{member.name}</span>
                  {isMe && <span className="shrink-0 text-xs font-normal text-zinc-500">나</span>}
                </p>
                <p className="mt-0.5 truncate text-xs text-zinc-500" title={member.email ?? undefined}>
                  {member.email ?? "이메일은 소유자만 볼 수 있습니다"}
                </p>
              </div>

              {isOwner && (
                <button
                  type="button"
                  onClick={() => onRemove(member)}
                  disabled={isLastOwner}
                  title={isLastOwner ? "마지막 소유자는 제거할 수 없습니다" : "프로젝트에서 제거"}
                  className="-mr-1 -mt-1 shrink-0 rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-auto flex items-center justify-between gap-2">
              {member.deactivated_at ? (
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">비활성</span>
              ) : (
                <span className="text-xs text-zinc-500">역할</span>
              )}
              {isOwner ? (
                <Select
                  aria-label={`${member.name} 역할`}
                  value={member.role}
                  disabled={isLastOwner}
                  onChange={(next) => onChangeRole(member.user_id, next as ProjectMemberRole)}
                  title={isLastOwner ? "마지막 소유자의 역할은 변경할 수 없습니다" : undefined}
                  options={ROLE_OPTIONS}
                  wrapperClassName="shrink-0"
                  className="min-w-[6.5rem] rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-cyan-500 focus:outline-none"
                />
              ) : (
                <span className="rounded-full bg-zinc-800/60 px-2.5 py-1 text-xs text-zinc-400">{member.role === "owner" ? "소유자" : "멤버"}</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
