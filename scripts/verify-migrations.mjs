import assert from "node:assert/strict";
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
      (select md5(string_agg(to_jsonb(m)::text, ',' order by id)) from public.chat_messages m) as message_hash
  `);
  return rows[0];
}

const db = new PGlite({ extensions: { pgcrypto } });
let backup;
let before;
const owner = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const member = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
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
      id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text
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
    insert into attachments(id,project_id,target_type,target_id,original_filename,storage_path)
      select a,project_id,'chat_message',id,'qa.txt',project_id::text||'/'||a::text||'/qa.txt'
      from chat_messages cross join (select gen_random_uuid() a) f where content='QA probe';
    insert into storage.objects(bucket_id,name) select 'attachments',storage_path from attachments where original_filename='qa.txt';
    reset role;
  `);
  path = (await db.query("select name from storage.objects")).rows[0].name;
  before = await snapshot(db);
  assert.ok(before.tasks > 0 && before.messages > 0, "Guest sample data missing");
  backup = await db.dumpDataDir("none");
} finally {
  await db.close();
}

const restored = new PGlite({ extensions: { pgcrypto }, loadDataDir: backup });
try {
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
  await checkAccess(member, true);
  await checkAccess(owner, true);
  await restored.query("delete from project_members where project_id=$1 and user_id=$2", [project, member]);
  await checkAccess(member, false);
  await assert.rejects(restored.exec("insert into realtime.messages(extension,topic) values ('presence',realtime.topic())"), { code: "42501" });
  console.log("Invitation, upgrade and access revocation verified in", Date.now() - started, "ms");
  console.log(`Restore verified after ${files.length} migrations (${before.tasks} tasks, ${before.messages} messages)`);
} finally {
  await restored.close();
}
