import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, JobRole, UserRow } from "../schema";

type Client = SupabaseClient<Database>;

/** 중복과 빈 값(null — 미배정·탈퇴 사용자 등)을 뺀 id 목록. */
export function uniqueIds(values: (string | null | undefined)[]): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

/** 현재 멤버와 프로젝트 이력에 등장한 사용자의 표시 정보만 조회한다. */
export async function fetchUsersById(
  supabase: Client,
  projectId: string,
  userIds: (string | null | undefined)[]
): Promise<Map<string, Pick<UserRow, "name" | "job_roles">>> {
  const ids = uniqueIds(userIds);
  if (ids.length === 0) return new Map();
  const users = new Map<string, Pick<UserRow, "name" | "job_roles">>();
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await supabase.rpc("list_project_display_users", {
      p_project_id: projectId, p_user_ids: ids.slice(start, start + 100),
    });
    if (error) throw error;
    for (const user of data ?? []) users.set(user.id, user);
  }
  return users;
}

export interface ProfileUpdate {
  name: string;
  jobRoles: JobRole[];
  statusMessage: string | null;
  avatarPath: string | null;
  previousAvatarPath?: string | null;
}

/** 내 프로필 저장 — RLS(users_update_self)가 본인 행만 허용한다. */
export async function updateMyProfile(supabase: Client, userId: string, update: ProfileUpdate): Promise<void> {
  const { error } = await supabase
    .from("users")
    .update({
      name: update.name,
      job_roles: update.jobRoles,
      status_message: update.statusMessage,
      avatar_url: update.avatarPath,
    })
    .eq("id", userId).select("id").single();
  if (error) throw error;
  const old = ownAvatarPath(update.previousAvatarPath ?? null, userId);
  if (old && old !== update.avatarPath) {
    try {
      const latest = await supabase.from("users").select("avatar_url").eq("id", userId).single();
      if (!latest.error && latest.data && ownAvatarPath(latest.data.avatar_url, userId) !== old) {
        const cleanup = await supabase.storage.from(AVATARS_BUCKET).remove([old]);
        if (cleanup.error) console.warn("이전 프로필 사진 정리 실패");
      }
    } catch {
      console.warn("이전 프로필 사진 정리 실패");
    }
  }
}

const AVATARS_BUCKET = "avatars";
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export function ownAvatarPath(value: string | null, userId: string): string | null {
  const path = value?.split("/storage/v1/object/public/avatars/").pop() ?? "";
  const [owner, filename, extra] = path.split("/");
  return owner === userId && /^avatar-\d+\.[a-z0-9]+$/.test(filename ?? "") && !extra ? path : null;
}

export async function signAvatar(supabase: Client, path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await supabase.storage.from(AVATARS_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

export async function uploadAvatar(supabase: Client, userId: string, file: File) {
  const extension = file.name.split(".").pop()?.replace(/[^A-Za-z0-9]/g, "").toLowerCase() || "png";
  const path = `${userId}/avatar-${Date.now()}.${extension}`;
  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return { path, url: await signAvatar(supabase, path) };
}
