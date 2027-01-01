-- 분류 전용 파일도 부모 삭제와 같은 트랜잭션에서만 정리 예약한다.
create trigger queue_asset_attachment_cleanup after delete on public.attachments
for each row when (old.target_type = 'asset_category' and old.storage_path is not null)
execute function public.queue_work_attachment_cleanup();

create trigger remove_category_attachments after delete on public.asset_categories
for each row execute function public.remove_work_attachments('asset_category');

create or replace function public.remove_asset_category(p_category_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.asset_categories where id = p_category_id;
  if not found then
    raise exception '삭제할 수 없는 분류입니다.' using errcode = '42501';
  end if;
end;
$$;

-- 버전 등록 응답이 유실됐을 때 이미 게시된 파일을 보상 삭제하지 않는다.
create function public.reconcile_asset_upload(p_category_id uuid, p_attachment_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.attachments
  where id = p_attachment_id and target_type = 'asset_category'
    and target_id = p_category_id and uploaded_by = auth.uid()
    and public.is_project_writable(project_id)
  for update;
  if not found then return false; end if;

  if exists(select from public.asset_syncs where attachment_id = p_attachment_id) then
    return exists(select from public.asset_syncs where attachment_id = p_attachment_id and category_id = p_category_id);
  end if;
  delete from public.attachments where id = p_attachment_id;
  return false;
end;
$$;
revoke all on function public.reconcile_asset_upload(uuid,uuid) from public, anon;
grant execute on function public.reconcile_asset_upload(uuid,uuid) to authenticated;

alter table public.guest_attachment_cleanup
  add column queued_at timestamptz not null default now(),
  add column quarantined_at timestamptz,
  add column quarantine_reason text;
grant update (quarantined_at, quarantine_reason) on public.guest_attachment_cleanup to service_role;
create index attachment_cleanup_pending_idx on public.guest_attachment_cleanup(queued_at,attachment_id)
  where quarantined_at is null;

-- 큐에 등록된 동안 ID를 다시 쓰지 못한다. 분류의 삭제와 신규 업로드도 직렬화한다.
create function public.guard_asset_attachment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.asset_categories where id = new.target_id and project_id = new.project_id for key share;
  if not found or exists (select from public.guest_attachment_cleanup where attachment_id = new.id) then
    raise exception '삭제된 분류 또는 정리 중인 첨부입니다.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_asset_attachment() from public, anon, authenticated;
create trigger guard_asset_attachment before insert on public.attachments
for each row when (new.target_type = 'asset_category') execute function public.guard_asset_attachment();

-- 잘못 이관된 데이터나 살아 있는 참조는 Storage 요청 전에 걸러낸다.
create function public.pending_attachment_cleanup()
returns table (attachment_id uuid, project_id uuid, storage_path text, queued_at timestamptz, in_use boolean)
language sql stable security definer set search_path = '' as $$
  select q.attachment_id, q.project_id, q.storage_path, q.queued_at,
    exists (select from public.attachments a where a.id = q.attachment_id or a.storage_path = q.storage_path)
  from public.guest_attachment_cleanup q where q.quarantined_at is null
  order by q.queued_at, q.attachment_id limit 500
$$;
create index if not exists attachments_storage_path_idx on public.attachments (storage_path)
  where storage_path is not null;
revoke all on function public.pending_attachment_cleanup() from public, anon, authenticated;
grant execute on function public.pending_attachment_cleanup() to service_role;

-- 등록된 객체는 유효한 첨부 경로가 있어야 한다. 임시 객체는 업로더만 24시간 접근한다.
-- 이전 서명 링크의 수명은 Storage 정책과 별개다.
create function public.is_staged_attachment(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  project uuid;
  attachment uuid;
begin
  project := split_part(p_name, '/', 1)::uuid;
  attachment := split_part(p_name, '/', 2)::uuid;
  return public.attachment_path_matches(project, attachment, p_name)
    and public.is_project_writable(project)
    and not exists (select from public.attachments a where a.id = attachment or a.storage_path = p_name)
    and not exists (select from public.guest_attachment_cleanup q where q.attachment_id = attachment);
exception when invalid_text_representation then return false;
end;
$$;
revoke all on function public.is_staged_attachment(text) from public, anon;
grant execute on function public.is_staged_attachment(text) to authenticated;

create function public.can_read_registered_attachment(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.attachments a
    where a.storage_path = p_name and public.attachment_path_matches(a.project_id,a.id,p_name)
      and public.is_project_member(a.project_id)
      and public.attachment_target_matches(a.project_id,a.target_type,a.target_id)
      and not exists (select from public.guest_attachment_cleanup q where q.attachment_id=a.id)
  )
$$;
revoke all on function public.can_read_registered_attachment(text) from public, anon;
grant execute on function public.can_read_registered_attachment(text) to authenticated;

drop policy attachments_bucket_select_member on storage.objects;
drop policy attachments_bucket_insert_member on storage.objects;
drop policy attachments_bucket_delete_member on storage.objects;
create policy attachments_bucket_select_member on storage.objects for select to authenticated
using (bucket_id='attachments' and (
  public.can_read_registered_attachment(name) or
  (owner_id = auth.uid()::text and created_at > now() - interval '24 hours' and public.is_staged_attachment(name))
));
create policy attachments_bucket_insert_member on storage.objects for insert to authenticated
with check (bucket_id='attachments' and public.is_staged_attachment(name));
create policy attachments_bucket_delete_member on storage.objects for delete to authenticated
using (bucket_id='attachments' and owner_id = auth.uid()::text
  and created_at > now() - interval '24 hours' and public.is_staged_attachment(name));

-- 연결 전 다른 멤버가 임시 파일의 경로만으로 메타데이터를 등록하지 못하게 한다.
create function public.check_attachment_upload_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (
    new.uploaded_by is distinct from auth.uid() or not exists (
      select from storage.objects o where o.bucket_id = 'attachments' and o.name = new.storage_path
        and o.owner_id = auth.uid()::text and o.created_at > now() - interval '24 hours'
    )
  ) then
    raise exception '업로드 소유자와 임시 파일의 유효 시간을 확인해 주세요.' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.check_attachment_upload_owner() from public, anon, authenticated;
create trigger check_attachment_upload_owner before insert on public.attachments
for each row when (new.storage_path is not null) execute function public.check_attachment_upload_owner();

-- Storage가 일부만 지웠거나 응답이 유실된 경우 객체가 실제로 사라진 항목만 완료한다.
create function public.ack_attachment_cleanup(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  remaining integer;
begin
  delete from public.guest_attachment_cleanup q
  where q.attachment_id = any(p_ids) and q.quarantined_at is null
    and not exists (select from storage.objects o where o.bucket_id='attachments' and o.name=q.storage_path)
    and not exists (select from public.attachments a where a.id=q.attachment_id or a.storage_path=q.storage_path);
  select count(*) into remaining from public.guest_attachment_cleanup where attachment_id = any(p_ids);
  return remaining;
end;
$$;
revoke all on function public.ack_attachment_cleanup(uuid[]) from public, anon, authenticated;
grant execute on function public.ack_attachment_cleanup(uuid[]) to service_role;
