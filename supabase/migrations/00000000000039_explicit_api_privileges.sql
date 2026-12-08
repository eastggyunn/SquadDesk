-- 기존 자동 권한을 제거하고 앱과 서버가 사용하는 Data API 권한을 명시한다.
revoke all on table
  public.users, public.projects, public.project_members, public.project_invitations,
  public.tasks, public.bugs, public.work_domains, public.sprints,
  public.chat_channels, public.chat_messages, public.task_comments,
  public.attachments, public.asset_categories, public.asset_syncs, public.latest_asset_syncs,
  public.notifications, public.notification_preferences, public.documents, public.document_task_links,
  public.github_installations, public.github_installation_access, public.project_repositories,
  public.builds, public.build_links, public.guest_attachment_cleanup
from public, anon, authenticated, service_role;

grant usage on schema public to authenticated, service_role;

-- 로그인 사용자와 Supabase 익명 로그인 게스트는 같은 authenticated 역할을 사용한다.
-- 행 접근 범위는 테이블과 security_invoker 뷰의 기존 RLS 정책을 따른다.
grant select on
  public.users, public.projects, public.project_members,
  public.latest_asset_syncs, public.github_installations, public.github_installation_access,
  public.project_repositories, public.builds
to authenticated;
grant select, insert, update, delete on
  public.tasks, public.bugs, public.work_domains, public.sprints, public.documents
to authenticated;
grant select, insert, update on
  public.chat_channels, public.notification_preferences
to authenticated;
grant select, insert, delete on
  public.chat_messages, public.task_comments, public.attachments, public.asset_categories,
  public.asset_syncs, public.document_task_links, public.build_links
to authenticated;
grant select, delete on public.notifications to authenticated;
grant delete on public.project_members to authenticated;
grant update (role) on public.project_members to authenticated;
grant update (name, job_roles, status_message, avatar_url) on public.users to authenticated;
grant update (original_filename) on public.attachments to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant update (build_source, workflow_path, branch_filter, disconnected_at)
  on public.project_repositories to authenticated;

-- GitHub 연동과 게스트 Storage 정리에 쓰는 서버 직접 접근.
-- Cron과 초대가 SECURITY DEFINER RPC에서 읽고 쓰는 테이블은 별도 직접 권한을 부여하지 않는다.
grant select, insert, update on public.github_installations, public.project_repositories to service_role;
grant select, insert, update, delete on public.github_installation_access to service_role;
grant select, insert on public.builds to service_role;
grant update (expired_at) on public.builds to service_role;
grant select, delete on public.guest_attachment_cleanup to service_role;

revoke execute on function
  public.accept_project_invitation(text),
  public.archive_project(uuid),
  public.assert_can_delete_chat_attachment(uuid),
  public.attachment_object_project_id(text),
  public.attachment_path_matches(uuid, uuid, text),
  public.attachment_target_matches(uuid, public.attachment_target_type, uuid),
  public.can_delete_attachment_object(text),
  public.create_project(text),
  public.create_project_invitation(uuid, text, text, integer),
  public.current_auth_email(),
  public.demo_teammate_ids(),
  public.disconnect_repositories_of_removed_member(),
  public.enforce_attachment_project(),
  public.enforce_project_name_unique_for_actor(),
  public.ensure_build_link_same_project(),
  public.ensure_build_repository_same_project(),
  public.ensure_document_task_link_same_project(),
  public.ensure_document_tree(),
  public.ensure_task_comment_same_project(),
  public.ensure_task_sprint_same_project(),
  public.filter_pending_notification_digest_ids(uuid[]),
  public.generate_due_soon_notifications(),
  public.get_project_invitation(text),
  public.guard_project_repository_update(),
  public.handle_new_auth_user(),
  public.handle_new_project(),
  public.hash_invitation_token(text),
  public.invitation_status(public.project_invitations, text),
  public.is_chat_attachment_deletable(public.attachment_target_type, uuid),
  public.is_project_active(uuid),
  public.is_project_member(uuid),
  public.is_project_owner(uuid),
  public.is_project_writable(uuid),
  public.list_notification_digest(),
  public.list_project_invitations(uuid),
  public.list_project_members(uuid),
  public.mark_notifications_emailed(uuid[]),
  public.normalize_project_name(text),
  public.notify_bug_changes(),
  public.notify_build_linked(),
  public.notify_build_ready(),
  public.notify_chat_message_mentions(),
  public.notify_member(uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid),
  public.notify_task_changes(),
  public.notify_task_comment_mentions(),
  public.prevent_last_owner_removal(),
  public.purge_stale_guests(interval),
  public.remove_asset_category(uuid),
  public.rename_project(uuid, text),
  public.restore_project(uuid),
  public.revoke_project_invitation(uuid),
  public.seed_guest_workspace(),
  public.set_updated_at(),
  public.shift_sprints(uuid, integer, boolean),
  public.skip_muted_notification()
from public, anon, authenticated, service_role;

grant execute on function
  public.accept_project_invitation(text),
  public.archive_project(uuid),
  public.assert_can_delete_chat_attachment(uuid),
  public.create_project(text),
  public.create_project_invitation(uuid, text, text, integer),
  public.get_project_invitation(text),
  public.list_project_invitations(uuid),
  public.list_project_members(uuid),
  public.remove_asset_category(uuid),
  public.rename_project(uuid, text),
  public.restore_project(uuid),
  public.revoke_project_invitation(uuid),
  public.seed_guest_workspace(),
  public.shift_sprints(uuid, integer, boolean)
to authenticated;

-- RLS가 인증 사용자 권한으로 평가하는 함수.
grant execute on function
  public.attachment_object_project_id(text),
  public.can_delete_attachment_object(text),
  public.is_chat_attachment_deletable(public.attachment_target_type, uuid),
  public.is_project_active(uuid),
  public.is_project_member(uuid),
  public.is_project_owner(uuid),
  public.is_project_writable(uuid)
to authenticated;

grant execute on function
  public.attachment_path_matches(uuid, uuid, text),
  public.attachment_target_matches(uuid, public.attachment_target_type, uuid),
  public.filter_pending_notification_digest_ids(uuid[]),
  public.generate_due_soon_notifications(),
  public.list_notification_digest(),
  public.mark_notifications_emailed(uuid[]),
  public.purge_stale_guests(interval)
to service_role;

create or replace function public.current_auth_email()
returns text
language sql
security definer
set search_path = public, auth
stable
as $$
  select lower(u.email)
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null and not u.is_anonymous;
$$;

comment on function public.current_auth_email() is
  '초대 검증에 사용할 로그인 계정의 확인된 이메일을 반환한다.';

create or replace function public.invitation_status(
  p_inv public.project_invitations,
  p_email text
)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select case
    when p_inv.status = 'revoked' then 'revoked'
    when p_inv.status = 'accepted' then 'accepted'
    when p_inv.expires_at <= now() then 'expired'
    when p_email is null then 'email_unconfirmed'
    when p_inv.email <> p_email then 'email_mismatch'
    when public.is_project_member(p_inv.project_id) then 'already_member'
    when not public.is_project_active(p_inv.project_id) then 'archived'
    else 'ok'
  end;
$$;
