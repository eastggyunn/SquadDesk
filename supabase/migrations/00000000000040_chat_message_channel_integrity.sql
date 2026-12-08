-- Check existing data before deploying:
-- select m.id, m.project_id, c.project_id as channel_project_id
-- from public.chat_messages m join public.chat_channels c on c.id = m.channel_id
-- where m.project_id <> c.project_id;

alter table public.chat_channels
  add constraint chat_channels_id_project_id_key unique (id, project_id);

alter table public.chat_messages
  drop constraint chats_channel_id_fkey,
  add constraint chat_messages_channel_project_fkey
    foreign key (channel_id, project_id)
    references public.chat_channels (id, project_id) on delete cascade;

create function public.require_active_chat_channel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Hold a lock until the insert commits so archiving cannot race the check.
  perform 1
  from public.chat_channels
  where id = new.channel_id
    and project_id = new.project_id
    and archived_at is null
  for share;

  if not found then
    raise exception 'Messages require an active channel in the same project'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function public.require_active_chat_channel() from public, anon, authenticated;

create trigger require_active_chat_channel
  before insert on public.chat_messages
  for each row execute function public.require_active_chat_channel();
