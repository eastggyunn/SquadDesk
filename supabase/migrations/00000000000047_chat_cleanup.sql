-- 메시지 삭제 권한은 기존 RLS가 검사한다. 첨부 삭제와 파일 정리 예약도 같은 트랜잭션에서 처리한다.
create trigger remove_message_attachments after delete on public.chat_messages
for each row execute function public.remove_work_attachments('chat_message');

create trigger queue_chat_attachment_cleanup after delete on public.attachments
for each row when (old.target_type = 'chat_message' and old.storage_path is not null)
execute function public.queue_work_attachment_cleanup();

create function public.lock_chat_attachment_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.chat_messages where project_id = new.project_id and id = new.target_id for key share;
  if not found or exists (select 1 from public.guest_attachment_cleanup where attachment_id = new.id) then
    raise exception '삭제된 메시지 또는 정리 중인 첨부입니다.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.lock_chat_attachment_parent() from public, anon, authenticated;
create trigger lock_chat_attachment_parent before insert on public.attachments
for each row when (new.target_type = 'chat_message') execute function public.lock_chat_attachment_parent();
