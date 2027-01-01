// verify-migrations의 일회성 PGlite DB와 별개인 합성 파일 사본을 사용한다.
// 파일 내용을 저장하지 않는 storage.objects 행만 복원된 경우를 성공으로 판정하지 않는다.
import assert from "node:assert/strict";
import {createHash, randomBytes} from "node:crypto";
import {mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function manifest(db) {
  const {rows} = await db.query(`
    select schemaname, tablename from pg_tables
    where schemaname in ('public','auth','storage') order by schemaname, tablename`);
  const tables = {};
  for (const {schemaname,tablename} of rows) {
    assert.match(schemaname,/^[a-z_]+$/);
    assert.match(tablename,/^[a-z0-9_]+$/);
    const name = schemaname + "." + tablename;
    const result = await db.query('select to_jsonb(t)::text as row from ' + name + ' t order by 1');
    tables[name] = digest(JSON.stringify(result.rows));
  }
  const policies = await db.query(`
    select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies
    order by schemaname,tablename,policyname`);
  return {tables,policies:digest(JSON.stringify(policies.rows)),policyCount:policies.rows.length};
}

async function objects(db) {
  const {rows} = await db.query(`
    select a.storage_path as name, o.id as object_id from attachments a
    left join storage.objects o on o.bucket_id='attachments' and o.name=a.storage_path
    where a.storage_path is not null order by a.storage_path`);
  assert.ok(rows.length>0 && rows.every(row=>row.object_id));
  return rows.map(row=>row.name);
}

export async function backupFixture(db) {
  const started = performance.now();
  // 검토 보류된 배치는 복구 중에 풀리지 않아야 한다.
  await db.exec("insert into notification_digest_batches(attempted_at,review_at,review_reason) values(now(),now(),'expired')");
  const before = await manifest(db);
  const paths = await objects(db);
  const directory = mkdtempSync(join(tmpdir(),"squaddesk-r01-"));
  const archive = new Map();
  const files = [];
  try {
    for(const name of paths) {
      const bytes = randomBytes(4096);
      const file = join(directory, digest(name));
      writeFileSync(file, bytes, {flag:"wx"});
      files.push(file);
      archive.set(name, {file, expected:digest(bytes)});
    }
    const backup = await db.dumpDataDir("none");
    const backupMs = Math.round(performance.now()-started);
    // 백업 이후 추가된 행 1건을 따로 남겨 복구 시점 차이를 실제로 확인한다.
    const {rows:[marker]} = await db.query("insert into service_runs(job,processed,sent,pending,uncertain,quarantined,failed) values ('cleanup',0,0,0,0,0,0) returning id");
    assert.equal((await db.query("select id from service_runs where id=$1",[marker.id])).rows.length,1);
    return {
      backup, cleanup,
      async verify(restored, start) {
        const after = await manifest(restored);
        assert.deepEqual(after, before);
        assert.equal((await restored.query("select id from service_runs where id=$1",[marker.id])).rows.length,0);
        assert.equal((await restored.query("select id from notification_digest_batches where review_at is not null")).rows.length,1);
        const restoredPaths = await objects(restored);
        assert.deepEqual(restoredPaths, paths);
        const recovered = new Map();
        const valid = () => restoredPaths.every(name => recovered.has(name) && digest(recovered.get(name))===archive.get(name).expected);
        assert.equal(valid(),false,"missing data must be rejected");
        for(const [name,{file}] of archive) recovered.set(name, readFileSync(file));
        assert.equal(valid(),true);
        recovered.get(paths[0])[0] ^= 1;
        assert.equal(valid(),false,"damaged copy must be rejected");
        recovered.set(paths[0],readFileSync(archive.get(paths[0]).file));
        assert.equal(valid(),true);
        console.log("R01 local restore", JSON.stringify({tables:Object.keys(before.tables).length,
          policies:before.policyCount,files:paths.length,bytes:paths.length*4096,backupMs,
          restoreAndCompareMs:Math.round(performance.now()-start),missingAtSnapshot:0,postSnapshotRowsExcluded:1}));
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
  function cleanup() {
    for(const file of files) unlinkSync(file);
    rmdirSync(directory);
  }
}
