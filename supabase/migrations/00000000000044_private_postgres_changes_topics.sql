-- Private Postgres Changes channels require topic read authorization as well as table RLS.
-- Clients publish neither Broadcast nor Presence on these topics.
create policy postgres_changes_read_scoped on realtime.messages for select to authenticated
  using (
    extension = 'broadcast' and exists (
      select 1
      from pg_catalog.regexp_match(
        (select realtime.topic()),
        '^(build-links|builds|tasks|task-comments|notifications|chat-attachments|chat-messages)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?$'
      ) as topic(parts)
      where (parts[3] is null) = (parts[1] in ('chat-attachments', 'chat-messages'))
        and case parts[1]
          when 'notifications' then parts[2] = (select auth.uid())::text
          when 'task-comments' then exists (
            select 1 from public.tasks t where t.id = parts[2]::uuid and public.is_project_member(t.project_id)
          )
          when 'chat-attachments' then exists (
            select 1 from public.chat_channels c where c.id = parts[2]::uuid and public.is_project_member(c.project_id)
          )
          when 'chat-messages' then exists (
            select 1 from public.chat_channels c where c.id = parts[2]::uuid and public.is_project_member(c.project_id)
          )
          else public.is_project_member(parts[2]::uuid)
        end
    )
  );
