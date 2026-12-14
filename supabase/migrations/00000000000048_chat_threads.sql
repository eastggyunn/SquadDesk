alter table public.chat_messages
  add column thread_id uuid,
  add unique (id, channel_id, project_id),
  add constraint chat_thread_parent foreign key (thread_id, channel_id, project_id)
    references public.chat_messages(id, channel_id, project_id) on delete set null (thread_id),
  add constraint chat_thread_not_self check (thread_id is distinct from id);
create index chat_thread_messages on public.chat_messages(thread_id, created_at, id) where thread_id is not null;

create function public.check_thread_root() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.chat_messages
      where id = new.thread_id and channel_id = new.channel_id and project_id = new.project_id and thread_id is null) then
    raise exception '같은 채널의 원본 메시지에만 답글을 달 수 있습니다.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.check_thread_root() from public, anon, authenticated;
create trigger check_thread_root before insert or update of thread_id on public.chat_messages
for each row when (new.thread_id is not null) execute function public.check_thread_root();
