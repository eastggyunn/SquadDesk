-- 알림함 조회와 개수, 읽음 처리, 삭제에 현재 프로젝트 멤버십을 적용한다.
alter policy notifications_select_own on public.notifications
  using (user_id = auth.uid() and public.is_project_member(project_id));

alter policy notifications_update_own on public.notifications
  using (user_id = auth.uid() and public.is_project_member(project_id))
  with check (user_id = auth.uid() and public.is_project_member(project_id));

alter policy notifications_delete_own on public.notifications
  using (user_id = auth.uid() and public.is_project_member(project_id));

create or replace function public.list_notification_digest()
returns table (
  notification_id  uuid,
  user_id          uuid,
  email            text,
  recipient_name   text,
  kind             text,
  actor_name       text,
  project_id       uuid,
  project_name     text,
  task_id          uuid,
  task_title       text,
  bug_id           uuid,
  bug_title        text,
  channel_id       uuid,
  channel_name     text,
  excerpt          text,
  detail           text,
  created_at       timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    n.id,
    n.user_id,
    au.email::text,
    u.name,
    n.kind,
    actor.name,
    p.id,
    p.name,
    n.task_id,
    t.title,
    n.bug_id,
    b.title,
    n.channel_id,
    ch.name,
    left(coalesce(c.content, m.content), 120),
    n.detail,
    n.created_at
  from public.notifications n
  join public.users u on u.id = n.user_id and u.deactivated_at is null
  join auth.users au on au.id = n.user_id and au.email is not null
  join public.projects p on p.id = n.project_id
  join public.project_members pm on pm.project_id = n.project_id and pm.user_id = n.user_id
  left join public.users actor on actor.id = n.actor_id
  left join public.tasks t on t.id = n.task_id
  left join public.bugs b on b.id = n.bug_id
  left join public.chat_channels ch on ch.id = n.channel_id
  left join public.task_comments c on c.id = n.comment_id
  left join public.chat_messages m on m.id = n.message_id
  left join public.notification_preferences pref on pref.user_id = n.user_id
  where n.read_at is null
    and n.emailed_at is null
    and n.created_at > now() - interval '3 days'
    and not (n.kind = any (coalesce(pref.email_muted_kinds, '{}')))
  order by n.user_id, n.created_at desc;
$$;

-- 각 외부 발송 요청 직전에 전달할 알림의 멤버십과 읽음/발송 상태를 다시 확인한다.
create function public.filter_pending_notification_digest_ids(p_ids uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select n.id
  from public.notifications n
  join public.project_members pm on pm.project_id = n.project_id and pm.user_id = n.user_id
  where n.id = any (p_ids) and n.read_at is null and n.emailed_at is null;
$$;

revoke all on function public.filter_pending_notification_digest_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.filter_pending_notification_digest_ids(uuid[]) to service_role;
