drop policy users_select_authenticated on public.users;

create policy users_select_project_peers on public.users for select to authenticated
  using (id = auth.uid() or exists (
    select 1 from public.project_members pm
    where pm.user_id = users.id and public.is_project_member(pm.project_id)
  ));

-- Historical records need a name even after the author leaves the project.
create function public.list_project_display_users(p_project_id uuid, p_user_ids uuid[])
returns table (id uuid, name text, job_roles public.job_role[])
language sql stable security definer set search_path = ''
as $$
  select u.id, u.name, case when pm.user_id is not null then u.job_roles else '{}'::public.job_role[] end
  from public.users u
  left join public.project_members pm on pm.project_id = p_project_id and pm.user_id = u.id
  where public.is_project_member(p_project_id) and u.id = any(p_user_ids)
    and (pm.user_id is not null
      or exists (select 1 from public.tasks t where t.project_id = p_project_id and u.id in (t.assignee_id, t.reporter_id))
      or exists (select 1 from public.bugs b where b.project_id = p_project_id and b.reporter_id = u.id)
      or exists (select 1 from public.chat_messages m where m.project_id = p_project_id and m.sender_id = u.id)
      or exists (select 1 from public.task_comments c where c.project_id = p_project_id and c.author_id = u.id)
      or exists (select 1 from public.attachments a where a.project_id = p_project_id and a.uploaded_by = u.id)
      or exists (select 1 from public.notifications n where n.project_id = p_project_id and n.user_id = auth.uid() and n.actor_id = u.id));
$$;

revoke execute on function public.list_project_display_users(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.list_project_display_users(uuid, uuid[]) to authenticated;

update storage.buckets set public = false where id = 'avatars';

create policy avatars_read_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy chat_presence_read_member on realtime.messages for select to authenticated
  using (extension = 'presence' and exists (
    select 1 from public.project_members pm
    where pm.user_id = auth.uid() and realtime.topic() = 'chat-presence-' || pm.project_id::text
  ));

create policy chat_presence_write_member on realtime.messages for insert to authenticated
  with check (extension = 'presence' and exists (
    select 1 from public.project_members pm
    where pm.user_id = auth.uid() and realtime.topic() = 'chat-presence-' || pm.project_id::text
  ));
