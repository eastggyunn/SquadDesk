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

  for (const file of files) {
    console.log("Applying", file);
    await db.exec(readFileSync(new URL(file, directory), "utf8"));
  }
  await db.exec(`
    set request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
    insert into auth.users (id, is_anonymous) values (auth.uid(), true);
    select public.seed_guest_workspace();
  `);
  before = await snapshot(db);
  assert.ok(before.tasks > 0 && before.messages > 0, "Guest sample data missing");
  backup = await db.dumpDataDir("none");
} finally {
  await db.close();
}

const restored = new PGlite({ extensions: { pgcrypto }, loadDataDir: backup });
try {
  assert.deepEqual(await snapshot(restored), before);
  console.log(`Restore verified after ${files.length} migrations (${before.tasks} tasks, ${before.messages} messages)`);
} finally {
  await restored.close();
}
