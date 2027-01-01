import assert from "node:assert/strict";

export async function verifyStage05(db,{project,owner,member,guest}) {
  const rows = async (sql,args=[]) => (await db.query(sql,args)).rows;
  const one = async (sql,args) => (await rows(sql,args))[0];
  const login = id => db.exec("set local role authenticated; set local request.jwt.claim.sub='" + id + "'");
  async function denied(sql,args,code="42501") {
    await db.exec("savepoint nope");
    await assert.rejects(db.query(sql,args),{code});
    await db.exec("rollback to nope");
  }
  await db.exec(`begin; set local request.jwt.claim.sub='${owner}';
    insert into github_installations(installation_id,account_login,account_type) values (333,'qa','User');
    insert into project_repositories(project_id,installation_id,repo_id,repo_full_name,connected_by,verified_github_user_id)
    values ('${project}',333,88,'test/qa','${owner}',22);
    insert into builds(project_id,repository_id,source,name,version_label,branch,github_artifact_id,html_url,created_at)
    select project_id,id,'artifact','같은 제목','v'||n,'qa/%_특수',n,'https://example.invalid/build',now()-make_interval(mins=>100-n)
    from project_repositories, generate_series(1,55) n where repo_id=88;`);
  const [b41,b42,b43] = (await rows("select id from builds where github_artifact_id between 41 and 43 order by github_artifact_id")).map(b=>b.id);
  const other = (await one("select id from projects where id<>$1 limit 1",[project])).id;
  const task = await one("select id,sprint_id from tasks where project_id=$1 and sprint_id is not null limit 1",[project]);
  const bug = await one("select id from bugs where project_id=$1 limit 1",[project]);
  const checks = JSON.stringify([{label:"점프",done:false},{label:"점프",done:true}]);
  await rows("update tasks set qa_checks=$1 where id=$2",[checks,task.id]);
  await rows("insert into build_links(project_id,build_id,task_id) values($1,$2,$3)",[project,b42,task.id]);
  await rows("insert into build_links(project_id,build_id,sprint_id) values($1,$2,$3)",[project,b42,task.sprint_id]);
  await rows("update bugs set status='Open',severity='Blocker',found_build_id=$1,fixed_build_id=$2 where id=$3",[b41,b42,bug.id]);
  await login(owner);
  const read = async id => (await one("select read_build_qa($1,$2) items",[project,id])).items;
  const confirm = "select confirm_build_qa($1,$2,$3,$4)";
  async function snapshot(id,carry=[]) {
    const {items} = await one("select preview_build_qa($1,$2,$3) items",[project,id,carry]);
    await denied(confirm,[project,id,carry,"[]"],"40001");
    await rows(confirm,[project,id,carry,JSON.stringify(items)]);
    await denied(confirm,[project,id,carry,JSON.stringify(items)],"40001");
    return read(id);
  }
  const first = await snapshot(b41);
  assert.deepEqual(first[0].relations,["found"]);
  const second = await snapshot(b42);
  const checks42 = second.filter(i => i.source_id === task.id);
  assert.equal(checks42.length,2);
  assert.deepEqual(checks42.map(i => i.label),["점프","점프"]);
  assert.notEqual(checks42[0].id,checks42[1].id);
  assert.deepEqual(checks42[0].relations,["direct","sprint"]);
  const item = second.find(i => i.source_id === bug.id);
  assert.deepEqual(item.relations,["fixed"]);
  const review = "select review_build_qa($1,$2,$3,$4,$5,$6)";
  await denied(review,[project,b42,item.id,0,"hold","   "],"23514");
  await denied(review,[project,b42,item.id,0,"recur",""],"23514");
  await rows(review,[project,b42,item.id,0,"recur","재현"]);
  await login(member);
  assert.deepEqual((await one("select previous_qa_builds($1,$2) options",[project,b43])).options.map(b=>b.id),[b42,b41]);
  await denied(review,[project,b42,item.id,0,"pass",""],"40001");
  await denied(review,[other,b42,item.id,1,"pass",""]);
  await denied(review,[project,b41,item.id,1,"pass",""]);
  const [third] = await snapshot(b43,[item.id]);
  assert.equal(third.history.some(h => h.build_id === b43),false);
  await rows(review,[project,b43,third.id,0,"hold","추가 확인"]);
  await rows(review,[project,b43,third.id,1,"pass",""]);
  await rows("update bugs set title='다른 제목' where id=$1",[bug.id]);
  const [saved] = await read(b43);
  assert.deepEqual(saved.history.map(h=>h.verdict),["pass","hold","recur"]);
  assert.equal(saved.status,"Open");
  assert.equal(saved.title,third.title);
  const previous = await read(b42);
  assert.equal(previous.find(i=>i.id===item.id).history[0].verdict,"recur");
  assert.equal(previous.filter(i => i.source_id === task.id && i.status).length,2);
  await login(guest);
  assert.deepEqual(await read(b43),[]);
  await denied(review,[project,b43,third.id,2,"pass",""]);
  console.log("Q17: snapshots, duplicate labels, 41→42→43, stale writes and project isolation verified");

  await login(member);
  const insert = "insert into personal_filters(project_id,screen,name,criteria) values ($1,'kanban',$2,$3) returning id";
  const conditions = {owner:"me",unresolved:true,priority:"High",deadline:"late",sprint:"current"};
  const filter = await one(insert,[project,"QA",conditions]);
  await denied(insert,[project,"qa",conditions],"23505");
  await denied(insert,[project,"없는 조건",{...conditions,owner:guest}],"22023");
  await denied(insert,[project,"허용 안 함",{...conditions,body:"x"}],"23514");
  await denied(insert,[project,"빈 조건",{owner:"me",unresolved:true}],"23514");
  await login(owner);
  assert.equal((await rows("select * from personal_filters where id=$1",[filter.id])).length,0);
  assert.equal((await rows("delete from personal_filters where id=$1 returning id",[filter.id])).length,0);
  await one(insert,[project,"QA",conditions]);
  await db.exec("reset role");
  await rows("insert into documents(project_id,title) values($1,'같은 제목')",[project]);
  await login(member);
  const search = "select * from search_workspace($1,$2,$3,$4)";
  const results = await rows(search,[project,"같은 제목",null,0]);
  assert.ok(results.some(r=>r.kind==="document"));
  assert.equal(results.filter(r=>r.kind==="build").length,6);
  const page = await rows(search,[project,"%_특수","build",50]);
  assert.equal(page.length,5);
  assert.equal(page[0].hint.includes("v5"),true);
  assert.deepEqual(await rows(search,[project,"%_특수","document",0]),[]);
  assert.deepEqual(await rows(search,[other,"같은 제목",null,0]),[]);
  await db.exec("reset role");
  await rows("update projects set archived_at=now() where id=$1",[project]);
  await login(member);
  await denied(review,[project,b43,third.id,2,"pass",""]);
  await denied(insert,[project,"보관",conditions]);
  console.log("Q18: saved filter RLS, validation, archive, literal search and 51st build verified");

  for (const id of [owner,member,guest]) {
    await login(id);
    await denied("select * from service_runs",[]);
    await denied("select service_overview(7)",[]);
    await denied("select record_service_run('mail',0,0,0,null)",[]);
  }
  await db.exec(`reset role;
    insert into guest_attachment_cleanup(attachment_id,project_id,storage_path)
      select id,'${project}','${project}/'||id||'/qa.txt' from (select gen_random_uuid() id from generate_series(1,501)) files;
    insert into notification_digest_batches(attempted_at,review_at,review_reason)
      values (now(),null,null),(now(),now(),'expired'),(null,null,null);
    set local role service_role;
    select record_service_run('cleanup',500,0,0,null);
    select record_service_run('mail',4,2,0,null);
    select record_service_run('webhook',2,0,0,null);
    select record_service_run('webhook',0,0,1,'processing')`);
  const {data} = await one("select service_overview(7) data");
  const mail = data.find(x=>x.job==="mail").last;
  assert.deepEqual([mail.uncertain,mail.quarantined,mail.pending,mail.sent],[1,1,1,2]);
  assert.equal(data.find(x=>x.job==="cleanup").last.pending,501);
  const webhook = data.find(x=>x.job==="webhook");
  assert.equal(webhook.last.failed,1);
  assert.equal(webhook.success,webhook.history[1].ran_at);
  assert.ok(!JSON.stringify(data).includes(project));
  await db.exec("rollback");
  console.log("Q19: service-only metrics, 501 queued, uncertain, quarantined and last success verified");
}
