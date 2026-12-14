-- 작업·버그 삭제와 첨부 메타데이터 삭제는 한 트랜잭션에서 처리한다.
create function public.remove_work_attachments() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.attachments
  where project_id = old.project_id and target_type = tg_argv[0]::public.attachment_target_type
    and target_id = old.id;
  return old;
end;
$$;

create trigger remove_task_attachments after delete on public.tasks
for each row execute function public.remove_work_attachments('task');
create trigger remove_bug_attachments after delete on public.bugs
for each row execute function public.remove_work_attachments('bug');

-- 게스트 정리와 같은 큐를 사용한다. 커밋 전에는 Cron에서 보이지 않는다.
create function public.queue_work_attachment_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.guest_attachment_cleanup (attachment_id, project_id, storage_path)
  values (old.id, old.project_id, old.storage_path)
  on conflict (attachment_id) do nothing;
  return old;
end;
$$;

create trigger queue_work_attachment_cleanup after delete on public.attachments
for each row when (old.target_type in ('task', 'bug') and old.storage_path is not null)
execute function public.queue_work_attachment_cleanup();

-- 업로드와 부모 삭제가 겹치면 부모 잠금이 풀린 후 존재 여부를 다시 확인한다.
create function public.lock_work_attachment_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.target_type = 'task' then
    perform 1 from public.tasks where id = new.target_id and project_id = new.project_id for key share;
  elsif new.target_type = 'bug' then
    perform 1 from public.bugs where id = new.target_id and project_id = new.project_id for key share;
  else
    return new;
  end if;
  if not found or exists (select 1 from public.guest_attachment_cleanup where attachment_id = new.id) then
    raise exception '삭제된 대상 또는 정리 중인 첨부입니다.' using errcode = '23503';
  end if;
  return new;
end;
$$;
create trigger lock_work_attachment_parent before insert on public.attachments
for each row execute function public.lock_work_attachment_parent();

revoke all on function public.remove_work_attachments(), public.queue_work_attachment_cleanup(),
  public.lock_work_attachment_parent() from public, anon, authenticated;
