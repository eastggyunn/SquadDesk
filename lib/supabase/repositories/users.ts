import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, JobRole, UserRow } from "../schema";

type Client = SupabaseClient<Database>;

/** 중복과 빈 값(null — 미배정·탈퇴 사용자 등)을 뺀 id 목록. */
export function uniqueIds(values: (string | null | undefined)[]): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

/** users 행을 id로 조회해 Map으로 돌려준다. 빈 값·중복은 걸러내고, 남는 id가 없으면 조회하지 않는다. */
export async function fetchUsersById(
  supabase: Client,
  userIds: (string | null | undefined)[]
): Promise<Map<string, UserRow>> {
  const usersById = new Map<string, UserRow>();
  const ids = uniqueIds(userIds);
  if (ids.length === 0) return usersById;
  const { data, error } = await supabase.from("users").select("*").in("id", ids);
  if (error) throw error;
  for (const user of data ?? []) usersById.set(user.id, user);
  return usersById;
}

export interface ProfileUpdate {
  name: string;
  jobRoles: JobRole[];
  statusMessage: string | null;
  avatarUrl: string | null;
}

/** 내 프로필 저장 — RLS(users_update_self)가 본인 행만 허용한다. */
export async function updateMyProfile(supabase: Client, userId: string, update: ProfileUpdate): Promise<void> {
  const { error } = await supabase
    .from("users")
    .update({
      name: update.name,
      job_roles: update.jobRoles,
      status_message: update.statusMessage,
      avatar_url: update.avatarUrl,
    })
    .eq("id", userId);
  if (error) throw error;
}

const AVATARS_BUCKET = "avatars";
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 프로필 사진을 공개 버킷 "avatars"의 내 폴더에 올리고 공개 URL을 돌려준다.
 * 파일 이름에 시각을 넣어 바꿀 때마다 주소가 달라지게 한다 — 브라우저 캐시에 옛 사진이 남지 않는다.
 */
export async function uploadAvatar(supabase: Client, userId: string, file: File): Promise<string> {
  const extension = file.name.split(".").pop()?.replace(/[^A-Za-z0-9]/g, "").toLowerCase() || "png";
  const path = `${userId}/avatar-${Date.now()}.${extension}`;
  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path).data.publicUrl;
}
