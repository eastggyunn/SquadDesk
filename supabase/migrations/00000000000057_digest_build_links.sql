-- 알림 키셋 정렬과 같은 인덱스. 기존 격리 배치와 현재 멤버 조건을 그대로 유지한다.
create index if not exists notifications_recipient_cursor_idx
  on public.notifications(user_id, created_at desc, id desc);

drop function public.list_notification_digest();
create function public.list_notification_digest()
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
  build_id         uuid,
  build_name       text,
  channel_id       uuid,
  channel_name     text,
  excerpt          text,
  detail           text,
  created_at       timestamptz
)
language sql
stable
security definer
set search_path = ''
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
    n.build_id,
    build.name,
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
  left join public.builds build on build.id = n.build_id and build.project_id = n.project_id
  left join public.chat_channels ch on ch.id = n.channel_id
  left join public.task_comments c on c.id = n.comment_id
  left join public.chat_messages m on m.id = n.message_id
  left join public.notification_preferences pref on pref.user_id = n.user_id
  where not exists (
      select from public.notification_digest_batches batch
      where batch.id = n.digest_batch_id and batch.review_at is not null
    )
    and n.read_at is null
    and n.emailed_at is null
    and n.created_at > now() - interval '3 days'
    and not (n.kind = any (coalesce(pref.email_muted_kinds, '{}')))
  order by n.user_id, n.created_at desc, n.id desc;
$$;

revoke execute on function public.list_notification_digest() from public, anon, authenticated;
grant execute on function public.list_notification_digest() to service_role;
