-- ============================================================
-- 프로필: 상태 메시지 + 프로필 사진 버킷
--
-- users에 짧은 상태 메시지를 더하고, 프로필 사진은 공개 버킷 "avatars"에 둔다.
-- 사진은 팀원 누구나 보는 표시용이라 public 버킷이고(서명 URL 없이 <img>로 바로 띄운다),
-- 오브젝트 경로는 "{user_id}/{파일}" — 자기 폴더에만 올리고 지울 수 있다.
-- users.name/job_roles/avatar_url/status_message 수정은 기존 users_update_self 정책을 따른다.
-- ============================================================

alter table public.users
  add column status_message text
    check (status_message is null or char_length(status_message) <= 80);

comment on column public.users.status_message is '프로필 상태 메시지(80자 이하). 비우면 null';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp', 'image/gif']) -- 2MB
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
