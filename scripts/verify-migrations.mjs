import assert from "node:assert/strict";
import { verifyStage05 } from "./verify-stage05.mjs";
import { backupFixture } from "./release-restore.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const directory = new URL("../supabase/migrations/", import.meta.url);
const files = readdirSync(directory).filter(name => name.endsWith(".sql")).sort();
assert.ok(files.length > 0, "No migrations found");

async function snapshot(db) {
  const { rows } = await db.query(`
    select
      (select count(*) from pg_tables where schemaname = 'public') as tables,
      (select count(*) from public.tasks) as tasks,
      (select count(*) from public.chat_messages) as messages,
      (select md5(string_agg(to_jsonb(t)::text, ',' order by id)) from public.tasks t) as task_hash,
      (select md5(string_agg(to_jsonb(m)::text, ',' order by id)) from public.chat_messages m) as message_hash,
      (select md5(string_agg(a.storage_path, ',' order by a.id)) from public.attachments a join storage.objects o on o.name=a.storage_path and o.bucket_id='attachments') as file_refs
  `);
  return rows[0];
}

async function checkFiles(db) {
  const count = async sql => (await db.query("select count(*)::int n from " + sql)).rows[0].n;
  const data = async sql => (await db.query(sql)).rows[0];
  await db.exec(`begin; set local role authenticated; set local request.jwt.claim.sub = '${member}'`);
  const category = (await data(`insert into asset_categories(project_id,label) values ('${project}','QA files') returning id`)).id;
  const files = {};
  for (const [target, table] of [["asset_category", "asset_categories"], ["task", "tasks"], ["bug", "bugs"]]) {
    const parent = target === "asset_category" ? category : (await data(`select id from ${table} where project_id='${project}' limit 1`)).id;
    const id = (await data("select gen_random_uuid() id")).id;
    const name = project + "/" + id + "/test.txt";
    const visible = () => count(`storage.objects where name='${name}'`);
    await db.exec(`insert into storage.objects(bucket_id,name,owner_id) values ('attachments','${name}',auth.uid()::text)`);
    assert.equal(await visible(), 1);
    await db.exec(`set local request.jwt.claim.sub = '${owner}'`);
    assert.equal(await visible(), 0);
    await db.exec(`set local request.jwt.claim.sub = '${member}';
      insert into attachments(id,project_id,target_type,target_id,original_filename,storage_path,uploaded_by)
      values ('${id}','${project}','${target}','${parent}','test.txt','${name}',auth.uid())`);
    assert.equal(await visible(), 1);
    files[target] = { id, parent, visible };
  }
  const publish = async request => (await db.query(
    "select publish_task_attachment($1,$2,$3,'test') ok", [request, category, files.task.id])).rows[0].ok;
  await db.exec("savepoint publication");
  assert.equal(await publish(member), true);
  assert.equal(await publish(member), false);
  assert.equal(await publish(editor), false);
  assert.equal(await count("asset_syncs where category_id='" + category + "'"), 1);
  await db.exec("rollback to publication");
  const sync = `asset_syncs where category_id='${category}'`;
  await db.exec(`insert into asset_syncs(category_id,attachment_id,source_label) values
    ('${category}','${files.asset_category.id}','direct'), ('${category}','${files.task.id}','shared')`);
  assert.equal((await data(`select reconcile_asset_upload('${category}','${files.asset_category.id}') ok`)).ok, true);
  await db.exec(`savepoint preserve; select remove_asset_category('${category}'); rollback to preserve`);
  assert.equal(await count(sync), 2);
  assert.equal(await files.asset_category.visible(), 1);
  await db.exec(`select remove_asset_category('${category}')`);
  assert.equal(await files.asset_category.visible(), 0);
  assert.equal(await files.task.visible(), 1);
  await db.exec(`savepoint repeat`);
  await assert.rejects(db.exec(`select remove_asset_category('${category}')`), { code: "42501" });
  await db.exec("rollback to repeat");
  await db.exec(`delete from tasks where id='${files.task.parent}'; delete from bugs where id='${files.bug.parent}';
    delete from chat_messages where content='QA probe'`);
  assert.equal(await files.task.visible(), 0);
  assert.equal(await files.bug.visible(), 0);
  assert.equal(await count(`storage.objects where name='${path}'`), 0);
  await db.exec("reset role");
  assert.equal(await count("storage.objects"), 4);
  assert.equal(await count("pending_attachment_cleanup() where not in_use"), 4);
  const ack = "select ack_attachment_cleanup(array(select attachment_id from pending_attachment_cleanup())) n";
  assert.equal((await data(ack)).n, 4);
  await db.exec("delete from storage.objects");
  assert.equal((await data(ack)).n, 0);
  assert.equal(await count("pending_attachment_cleanup()"), 0);
  await db.exec("rollback");
  await db.exec(`begin; update projects set archived_at=now() where id='${project}'; set local role authenticated;
    set local request.jwt.claim.sub='${owner}'`);
  assert.equal(await count(`storage.objects where name='${path}'`), 1);
  await db.exec("rollback");
  console.log("Attachment staging, rollback, shared source, archive and 4 deletion paths verified");
}

async function checkWork(db) {
  const rows = async (sql, params) => (await db.query(sql, params)).rows;
  const reject = async (sql, params, code) => {
    await db.exec("savepoint invalid_input");
    await assert.rejects(db.query(sql, params), { code });
    await db.exec("rollback to invalid_input");
  };
  await db.exec("begin; set local role authenticated; set local request.jwt.claim.sub='" + member + "'");
  const order = () => rows("select id,updated_at::text as stamp from work_domains where project_id=$1 order by sort_order,id", [project]);
  const before = await order();
  assert.ok(before.length > 1);
  const reverse = [...before].reverse();
  const ids = reverse.map(d => d.id), stamps = reverse.map(d => d.stamp);
  const reorder = "select id from reorder_work_domains($1,$2,$3)";
  await reject(reorder, [project, ids, ["2001-01-01", ...stamps.slice(1)]], "40001");
  await reject(reorder, [project, ids.slice(1), stamps.slice(1)], "40001");
  assert.deepEqual(await order(), before);
  assert.deepEqual((await rows(reorder, [project, ids, stamps])).map(d => d.id), ids);
  await reject("update work_domains set sort_order=1 where id=$1", [ids[0]], "42501");
  const [task] = await rows("select id from tasks where project_id=$1 limit 1", [project]);
  await reject("update tasks set title=$2 where id=$1", [task.id, "　 \t"], "23514");
  await reject("update tasks set start_date='2027-01-03',due_date='2027-01-01' where id=$1", [task.id], "23514");
  assert.equal((await rows("update tasks set start_date=null,due_date='2027-01-01' where id=$1 returning id", [task.id])).length,1);
  const [bug] = await rows("select id from bugs where project_id=$1 limit 1", [project]);
  await reject("update bugs set location='  ' where id=$1", [bug.id], "23514");
  const assign = "update bugs set assignee_id=$1 where id=$2 returning assignee_id";
  await reject(assign, [guest, bug.id], "23503");
  assert.equal((await rows(assign,[member,bug.id]))[0].assignee_id, member);
  assert.equal((await rows(assign,[editor,bug.id]))[0].assignee_id, editor);
  const message = "insert into chat_messages(id, project_id, channel_id, sender_id, content, mentioned_user_ids) " +
    "select $1,project_id,id,auth.uid(),'@owner',array[$2::uuid] from chat_channels where project_id=$3 and archived_at is null limit 1";
  await db.query(message, [member,owner,project]);
  await reject(message,[member,owner,project],"23505");
  await db.exec("reset role");
  assert.equal((await rows("select id from notifications where message_id=$1 and user_id=$2", [member,owner])).length, 1);
  await db.query("delete from project_members where user_id=$1 and project_id=$2", [editor,project]);
  assert.equal((await rows("select assignee_id from bugs where id=$1",[bug.id]))[0].assignee_id,null);
  await db.exec("rollback");
  console.log("Domain order, stale updates, dates, assignments, publication and duplicate message checks passed");
}

async function checkBuilds(db) {
  for (const state of ["active", "archived", "suspended", "disconnected"]) {
    await db.exec(`begin; set local request.jwt.claim.sub='${owner}';
      insert into github_installations (installation_id,account_login,account_type) values (123,'example','User');
      insert into project_repositories(project_id,installation_id,repo_id,repo_full_name,connected_by,verified_github_user_id)
      values ('${project}',123,44,'example/demo','${owner}',33)`);
    const links = async id => (await db.query("select * from active_build_links(44,$1)",[id])).rows.length;
    assert.equal(await links(123), 1);
    assert.equal(await links(124), 0);
    if (state === "archived") await db.exec(`update projects set archived_at=now() where id='${project}'`);
    if (state === "suspended") await db.exec("update github_installations set suspended_at=now()");
    if (state === "disconnected") await db.exec("update project_repositories set disconnected_at=now()");
    const expected = state === "active" ? 1 : 0;
    assert.equal(await links(123), expected);
    const insert = `insert into builds(project_id,repository_id,source,name,version_label,github_artifact_id,html_url)
      select project_id,id,'artifact','test.zip','v1',33,'https://example.invalid/build' from project_repositories where repo_id=44
      on conflict do nothing`;
    await db.exec(insert + ";" + insert);
    const { rows } = await db.query(`select (select count(*) from builds) builds,
      (select count(*) from notifications where kind='build_ready') notices`);
    assert.equal(rows[0].builds, expected, state);
    const recipients = await db.query("select user_id from project_members where project_id=$1 and user_id<>$2", [project, owner]);
    assert.ok(recipients.rows.length > 0);
    assert.equal(rows[0].notices, expected * recipients.rows.length, state);
    if (expected) {
      const digest = await db.query("select build_id,build_name from list_notification_digest() where kind='build_ready'");
      assert.ok(digest.rows.some(row => row.build_id && row.build_name === "test.zip"));
    }
    await db.exec("rollback");
  }
  console.log("Build link, archive, suspension, disconnection and duplicate delivery verified");
}

const db = new PGlite({ extensions: { pgcrypto } });
let fixture;
let before;
const owner = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const member = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const editor = "cccccccc-cccc-4ccc-accc-cccccccccccc";
const guest = "dddddddd-dddd-4ddd-addd-dddddddddddd";
let project;
let path;
const started = Date.now();
try {
  // Only the Supabase schema needed by the migrations. No external services or live data.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create schema realtime;
    create schema extensions;
    create table auth.users (
      id uuid primary key, instance_id uuid, email text, aud text, role text,
      encrypted_password text, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
      created_at timestamptz default now(), updated_at timestamptz, email_confirmed_at timestamptz,
      is_anonymous boolean default false, confirmation_token text, recovery_token text,
      email_change_token_new text, email_change text
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select jsonb_build_object('is_anonymous', true) $$;
    create table storage.buckets (
      id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text, created_at timestamptz default now()
    );
    create function storage.foldername(text) returns text[] language sql as
      $$ select string_to_array(regexp_replace($1, '[^/]+$', ''), '/') $$;
    create table realtime.messages (extension text, topic text);
    create function realtime.topic() returns text language sql stable as
      $$ select current_setting('realtime.topic', true) $$;
  `);

  let previous;
  for (const file of files) {
    console.log("Applying", file);
    await db.exec(readFileSync(new URL(file, directory), "utf8"));
    if (file.startsWith("00000000000046_")) {
      await db.exec(`
        set request.jwt.claim.sub = '${owner}';
        insert into auth.users (id, is_anonymous) values (auth.uid(), true);
        select public.seed_guest_workspace();
      `);
      previous = await snapshot(db);
    }
  }
  const upgraded = await snapshot(db);
  assert.equal(upgraded.tasks, previous.tasks);
  assert.equal(upgraded.messages, previous.messages);
  assert.equal((await db.query("select count(*)::int n from tasks where qa_checks = '[]'")).rows[0].n, previous.tasks);
  // Simulate confirmed users and Supabase-managed schemas only inside this in-memory DB.
  await db.exec(`
    update auth.users set email='owner@example.invalid', email_confirmed_at=now(), is_anonymous=false where id=auth.uid();
    insert into auth.users(id,email) values ('${member}','member@example.invalid');
    create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{"is_anonymous":false}'::jsonb $$;
    grant usage on schema auth,storage,realtime to authenticated;
    alter table realtime.messages enable row level security;
    alter table storage.objects enable row level security;
    grant select,insert on realtime.messages,storage.objects to authenticated;
    set role authenticated;
  `);
  project = (await db.query("select id from projects limit 1")).rows[0].id;
  const { token } = (await db.query("select create_project_invitation($1,'member@example.invalid') token", [project])).rows[0];
  const accept = async () => (await db.query("select status from accept_project_invitation($1)", [token])).rows[0].status;
  await db.exec(`set request.jwt.claim.sub = '${member}'`);
  assert.equal(await accept(), "email_unconfirmed");
  await db.exec("reset role; update auth.users set email_confirmed_at=now() where id=auth.uid(); set role authenticated");
  assert.equal(await accept(), "ok");
  await db.exec(`
    set realtime.topic='chat-presence-${project}';
    insert into realtime.messages(extension,topic) values ('presence',realtime.topic());
    insert into chat_messages(project_id,channel_id,sender_id,content)
      select project_id,id,auth.uid(),'QA probe' from chat_channels where project_id='${project}' and archived_at is null limit 1;
    insert into storage.objects(bucket_id,name,owner_id)
      values ('attachments','${project}/32143214-3214-4214-b214-321432143214/qa.txt',auth.uid()::text);
    insert into attachments(id,project_id,target_type,target_id,original_filename,storage_path,uploaded_by)
      select '32143214-3214-4214-b214-321432143214', project_id,'chat_message',id,'qa.txt',
        '${project}/32143214-3214-4214-b214-321432143214/qa.txt',auth.uid()
      from chat_messages where content='QA probe';
    reset role;
  `);
  path = (await db.query("select name from storage.objects")).rows[0].name;
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values ('${editor}','editor@example.invalid',now());
    insert into auth.users(id,is_anonymous) values ('${guest}',true);
    insert into project_members(project_id,user_id) values ('${project}','${editor}');
    set request.jwt.claim.sub='${editor}';
    select create_project('QA other');
  `);
  await checkFiles(db);
  await checkBuilds(db);
  await verifyStage05(db, {project, owner, member, guest});
  await checkWork(db);
  before = await snapshot(db);
  assert.ok(before.tasks > 0 && before.messages > 0, "Guest sample data missing");
  fixture = await backupFixture(db);
} finally {
  await db.close();
}

const recoveryStart = performance.now();
const restored = new PGlite({ extensions: { pgcrypto }, loadDataDir: fixture.backup });
try {
  await fixture.verify(restored,recoveryStart);
  assert.deepEqual(await snapshot(restored), before);
  async function checkAccess(user, allowed) {
    await restored.exec(`set role authenticated; set request.jwt.claim.sub='${user}'; set realtime.topic='chat-presence-${project}'`);
    const { rows } = await restored.query(`
      select exists(select from chat_messages where content='QA probe') as chat,
             exists(select from attachments where storage_path=$1) as attachment,
             exists(select from storage.objects where name=$1) as object,
             exists(select from realtime.messages) as presence`, [path]);
    assert.deepEqual(rows[0], { chat: allowed, attachment: allowed, object: allowed, presence: allowed });
  }
  await checkAccess(guest, false);
  await checkAccess(editor, true);
  assert.equal((await restored.query("select count(*) n from projects")).rows[0].n, 2);
  await checkAccess(member, true);
  assert.equal((await restored.query("select count(*) n from projects")).rows[0].n, 1);
  await checkAccess(owner, true);
  await restored.query("delete from project_members where project_id=$1 and user_id=$2", [project, member]);
  assert.equal((await restored.query("select count(*) n from membership_revisions")).rows[0].n, 0);
  await checkAccess(member, false);
  assert.deepEqual((await restored.query("select user_id from membership_revisions")).rows, [{ user_id: member }]);
  await assert.rejects(restored.exec("insert into realtime.messages(extension,topic) values ('presence',realtime.topic())"), { code: "42501" });
  console.log("Invitation, upgrade and access revocation verified in", Date.now() - started, "ms");
  console.log(`Restore verified after ${files.length} migrations (${before.tasks} tasks, ${before.messages} messages)`);
} finally {
  fixture.cleanup();
  await restored.close();
}
