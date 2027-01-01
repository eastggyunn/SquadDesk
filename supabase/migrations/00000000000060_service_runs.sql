-- 개인·프로젝트·외부 이벤트 식별자와 원문을 저장하지 않는 서비스 전용 실행 요약.
create table public.service_runs (
  sequence_no bigint generated always as identity,
  id uuid primary key default gen_random_uuid(),
  ran_at timestamptz not null default clock_timestamp(),
  job text not null check (job in ('mail','cleanup','webhook')),
  processed int not null check (processed>=0),
  sent int not null check (sent>=0),
  pending int not null check (pending>=0),
  uncertain int not null check (uncertain>=0),
  quarantined int not null check (quarantined>=0),
  failed int not null check (failed>=0),
  oldest_at timestamptz,
  issue text check (issue in ('disabled','processing','invalid_payload','collection','uncertain'))
);
create index service_runs_recent on public.service_runs(job,ran_at desc,sequence_no desc);
create index service_runs_success on public.service_runs(job,ran_at desc,sequence_no desc) where failed=0 and issue is null;
alter table public.service_runs enable row level security;
revoke all on public.service_runs from public,anon,authenticated,service_role;

create function public.record_service_run(p_job text,p_processed int,p_sent int,p_failed int,p_issue text)
returns void language plpgsql security definer set search_path='' as $$
declare waiting int:=0; unresolved int:=0; held int:=0; oldest timestamptz;
begin
  if p_job='mail' then
    select count(*) filter(where review_at is null and attempted_at is null),
           count(*) filter(where review_at is null and attempted_at is not null),
           count(*) filter(where review_at is not null),min(created_at)
      into waiting,unresolved,held,oldest from public.notification_digest_batches;
  elsif p_job='cleanup' then
    select count(*) filter(where quarantined_at is null),count(*) filter(where quarantined_at is not null),
           min(queued_at) filter(where quarantined_at is null)
      into waiting,held,oldest from public.guest_attachment_cleanup;
  end if;
  insert into public.service_runs(job,processed,sent,failed,issue,pending,uncertain,quarantined,oldest_at)
    values(p_job,p_processed,p_sent,p_failed,p_issue,waiting,unresolved,held,oldest);
exception when others then
  -- 집계 실패가 마지막 성공처럼 표시되지 않게 별도 표식을 남긴다.
  insert into public.service_runs(job,processed,sent,failed,issue,pending,uncertain,quarantined)
    values(p_job,0,0,0,'collection',0,0,0);
end $$;

create function public.service_overview(p_days int)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_agg(jsonb_build_object('job',jobs.job,
    'last',(select to_jsonb(r) - 'sequence_no' from public.service_runs r where r.job=jobs.job order by ran_at desc,sequence_no desc limit 1),
    'success',(select ran_at from public.service_runs r where r.job=jobs.job and failed=0 and issue is null order by ran_at desc,sequence_no desc limit 1),
    'history',(select coalesce(jsonb_agg(to_jsonb(recent) - 'sequence_no' order by ran_at desc,sequence_no desc),'[]') from (
      select * from public.service_runs r where r.job=jobs.job
        and ran_at>=now()-make_interval(days=>case when p_days in (1,7,30) then p_days else 7 end)
        order by ran_at desc,sequence_no desc limit 50
    ) recent)))
  from (values ('mail'), ('cleanup'), ('webhook')) as jobs(job);
$$;
revoke all on function public.record_service_run(text,int,int,int,text), public.service_overview(int) from public,anon,authenticated;
grant execute on function public.record_service_run(text,int,int,int,text), public.service_overview(int) to service_role;
