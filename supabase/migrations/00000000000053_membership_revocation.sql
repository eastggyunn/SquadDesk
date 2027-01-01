-- 탈퇴한 프로젝트의 RLS를 이미 통과할 수 없는 사용자에게 재검증 신호만 보낸다.
-- 다른 사람의 정보나 이전 프로젝트 내용 없이 사용자당 한 행만 유지한다.
create table public.membership_revisions (
  user_id uuid primary key references public.users(id) on delete cascade,
  changed_at timestamptz not null default now()
);
alter table public.membership_revisions enable row level security;
revoke all on public.membership_revisions from public, anon, authenticated;
grant select on public.membership_revisions to authenticated;
create policy membership_revision_own on public.membership_revisions for select to authenticated
  using (user_id = (select auth.uid()));

create function public.signal_membership_removal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.membership_revisions(user_id)
    select id from public.users where id = old.user_id
    on conflict (user_id) do update set changed_at = now();
  return old;
end;
$$;
revoke all on function public.signal_membership_removal() from public, anon, authenticated;
create trigger signal_membership_removal after delete on public.project_members
for each row execute function public.signal_membership_removal();

alter publication supabase_realtime add table public.membership_revisions;
create policy membership_revision_topic on realtime.messages for select to authenticated
  using (
    extension = 'broadcast' and split_part((select realtime.topic()), '-', 1) = 'membership'
    and (select realtime.topic()) like 'membership-' || (select auth.uid())::text || '-%'
  );
