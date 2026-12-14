import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { matchesSavedFields } from "../lib/supabase/repositories/save-retry.ts";

const migration = name => readFileSync(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8");

test("저장 재시도는 동일 내용만 성공으로 인정한다", () => {
  const fields = { title: "A", description: null, status: "Todo" };
  assert.ok(matchesSavedFields({ ...fields, id: "1" }, fields));
  assert.ok(!matchesSavedFields({ ...fields, status: "Done" }, fields));
  assert.ok(!matchesSavedFields({ title: "A" }, fields));
  assert.ok(!matchesSavedFields(null, fields));
});

test("메시지 삭제 롤백, 개별 첨부 삭제, 부모 삭제 및 늦은 업로드", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated;
    create type attachment_target_type as enum ('task','bug','chat_message');
    create table tasks(id uuid primary key, project_id uuid);
    create table bugs(like tasks including all);
    create table chat_messages(like tasks including all);
    create table attachments(id uuid primary key,project_id uuid,target_id uuid,target_type attachment_target_type,storage_path text);
    create table guest_attachment_cleanup(attachment_id uuid primary key,project_id uuid,storage_path text);`);
  await db.exec(migration("00000000000045_work_attachment_cleanup"));
  await db.exec(migration("00000000000047_chat_cleanup"));
  const project = crypto.randomUUID(), msg = crypto.randomUUID();
  const upload = "insert into attachments values(gen_random_uuid(),$1,$2,'chat_message','file')";
  await db.query("insert into chat_messages values($1,$2)", [msg, project]);
  for (let i=0; i<2; i++) await db.query(upload, [project, msg]);
  const counts = async () => (await db.query("select (select count(*) from attachments) files, (select count(*) from guest_attachment_cleanup) queued")).rows[0];
  await db.exec("begin; delete from chat_messages; rollback;");
  assert.deepEqual(await counts(), { files: 2, queued: 0 });
  await db.exec("delete from attachments where id=(select id from attachments limit 1)");
  assert.deepEqual(await counts(), { files: 1, queued: 1 });
  await db.exec("delete from chat_messages");
  assert.deepEqual(await counts(), { files: 0, queued: 2 });
  await assert.rejects(db.query(upload, [project, msg]), { code: "23503" });
});

import { dueGroup, daysLate } from "../lib/work-dates.ts";

test("지연 일수와 마감일 구분", () => {
  assert.equal(daysLate("2024-02-28", "2024-03-01"), 2);
  assert.equal(dueGroup("2026-12-13", "2026-12-14"), "late");
  assert.equal(dueGroup("2026-12-14", "2026-12-14"), "today");
  assert.equal(dueGroup(undefined, "2026-12-14"), "none");
});

test("스레드는 같은 채널의 원문에만 연결되고 원문 삭제 후 답글이 유지된다", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create role anon; create role authenticated; create table chat_messages(id uuid primary key, channel_id uuid, project_id uuid, created_at timestamptz default now())");
  await db.exec(migration("00000000000048_chat_threads"));
  const project = crypto.randomUUID(), channel = crypto.randomUUID(), parent = crypto.randomUUID(), reply = crypto.randomUUID();
  const insert = (id, ch, root) => db.query("insert into chat_messages(id, channel_id, project_id, thread_id) values($1,$2,$3,$4)", [id, ch, project, root]);
  await insert(parent, channel, null);
  await assert.rejects(insert(reply, crypto.randomUUID(), parent), { code: "23503" });
  await insert(reply, channel, parent);
  await assert.rejects(insert(crypto.randomUUID(), channel, reply), { code: "23503" });
  await db.query("delete from chat_messages where id=$1", [parent]);
  assert.deepEqual((await db.query("select id,thread_id from chat_messages")).rows, [{ id: reply, thread_id: null }]);
});

import { sprintReport } from "../lib/sprint-report.ts";

test("스프린트 리포트는 완료된 작업을 지연에서 제외하고 미통과 QA를 표시한다", () => {
  const tasks = [
    { status: "Done", dueDate: "2026-12-01", qaChecks: [{ label: "a", done: true }] },
    { status: "QA", dueDate: "2026-12-02", qaChecks: [{ label: "b", done: false }] },
    { status: "Todo" },
  ];
  const report = sprintReport(tasks, "2026-12-03");
  assert.equal(report.completion, 33);
  assert.deepEqual(report.overdue, [tasks[1]]);
  assert.equal(report.passed, 1);
  assert.deepEqual(report.unverified, [tasks[1]]);
  assert.equal(sprintReport([], "2026-12-03").completion, 0);
});

test("QA 체크리스트 저장과 잘못된 형식 거부, JSON 필드 순서가 달라도 재시도 성공", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create table tasks(id int primary key);");
  await db.exec(migration("00000000000049_task_qa"));
  const checks = [{ label: "로그인", done: false }];
  const result = await db.query("insert into tasks values (1,$1) returning qa_checks", [JSON.stringify(checks)]);
  assert.ok(matchesSavedFields(result.rows[0], { qa_checks: checks }));
  assert.ok(!matchesSavedFields(result.rows[0], { qa_checks: [{ label: "로그인", done: true }] }));
  for (const value of [{}, [{}], [{ label: " ", done: true }], [{ label: "a", done: 0 }]]) {
    await assert.rejects(db.query("insert into tasks values (2,$1)", [JSON.stringify(value)]), { code: "23514" });
  }
});

test("빌드별 발견·수정 이력과 프로젝트 간 연결 차단", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create table builds(id uuid primary key,project_id uuid not null); create table bugs(project_id uuid not null)");
  await db.exec(migration("00000000000046_bug_builds"));
  const project = crypto.randomUUID(), first = crypto.randomUUID(), second = crypto.randomUUID();
  await db.query("insert into builds values($1,$3),($2,$3)", [first, second, project]);
  const insert = "insert into bugs(project_id,found_build_id,fixed_build_id) values ($1,$2,$3)";
  await assert.rejects(db.query(insert,[crypto.randomUUID(),first,second]), { code: "23503" });
  await db.query(insert,[project, first, second]);
  assert.deepEqual((await db.query("select found_build_id,fixed_build_id from bugs")).rows,
    [{ found_build_id: first, fixed_build_id: second }]);
  await db.query("delete from builds where id=$1",[second]);
  assert.equal((await db.query("select fixed_build_id from bugs")).rows[0].fixed_build_id, null);
});

test("에셋 복원은 과거 파일을 최신으로 되돌리고 앞선 이력을 유지한다", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated;
    create table projects(id uuid primary key); create table users(id uuid primary key);
    create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end;$$;
    create table work_domains(id uuid primary key, project_id uuid);
    create table tasks(id uuid primary key, project_id uuid,domain_id uuid references work_domains(id));
    create table bugs(id uuid primary key, project_id uuid,task_id uuid references tasks(id));`);
  await db.exec(migration("00000000000006_attachments_and_synced_assets"));
  await db.exec(migration("00000000000041_project_reference_integrity"));
  const id = crypto.randomUUID(), category = crypto.randomUUID(), a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.query("insert into projects values($1)", [id]);
  await db.query("insert into asset_categories(id,project_id,label) values($1,$2,'Art')", [category,id]);
  for (const file of [a,b]) {
    await db.query("insert into attachments(id,project_id,target_type,target_id,original_filename,storage_path) values ($1,$2,'task',gen_random_uuid(),'sheet.png',$3)", [file,id,id+'/'+file+'/sheet.png']);
  }
  const add = "insert into asset_syncs(category_id,attachment_id,source_label,created_at) values($1,$2,'version',$3)";
  await db.query(add,[category,a,'2026-01-01']);
  await db.query(add,[category,b,'2026-01-02']);
  await db.query("insert into asset_syncs(category_id,attachment_id,source_label) values($1,$2,'restore')", [category,a]);
  assert.equal((await db.query("select attachment_id from latest_asset_syncs")).rows[0].attachment_id, a);
  assert.equal((await db.query("select count(*) from asset_syncs")).rows[0].count, 3);
});
