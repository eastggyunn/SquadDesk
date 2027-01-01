-- 이미 요청했으나 전송 결과를 확인할 수 없는 배치는 선점한 알림을 그대로 보존한다.
alter table public.notification_digest_batches
  add column review_at timestamptz,
  add column review_reason text,
  add constraint digest_review_state check (
    (review_at is null and review_reason is null) or
    (review_at is not null and review_reason is not null and attempted_at is not null)
  );
create index notification_digest_active on public.notification_digest_batches(created_at)
  where review_at is null;

-- 검토 대기 중인 알림이 조회 한도를 채워 신규 알림을 밀어내지 않도록 한다.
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
  where not exists (
      select from public.notification_digest_batches batch
      where batch.id = n.digest_batch_id and batch.review_at is not null
    )
    and n.read_at is null
    and n.emailed_at is null
    and n.created_at > now() - interval '3 days'
    and not (n.kind = any (coalesce(pref.email_muted_kinds, '{}')))
  order by n.user_id, n.created_at desc;
$$;
