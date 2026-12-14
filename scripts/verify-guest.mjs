import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

// Only run against the disposable stack created by the guest CI job.
const site = "http://127.0.0.1:3000";
const api = "http://127.0.0.1:54321";
assert.equal(process.env.NEXT_PUBLIC_SITE_URL, site);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
const guest = () => createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const owner = guest();
const outsider = guest();
assert.ifError((await owner.auth.signInAnonymously()).error);
assert.ifError((await outsider.auth.signInAnonymously()).error);
assert.ifError((await owner.rpc("seed_guest_workspace")).error);
const { data: project } = await owner.from("projects").select("id").single().throwOnError();
const bucket = owner.storage.from("attachments");
const file = `${project.id}/${crypto.randomUUID()}/probe.txt`;
const bytes = Buffer.from("SquadDesk isolated storage restore");
const hash = data => createHash("sha256").update(data).digest("hex");
assert.ifError((await bucket.upload(file, bytes, { contentType: "text/plain" })).error);
const download = async () => {
  const { data, error } = await bucket.download(file);
  assert.ifError(error);
  return Buffer.from(await data.arrayBuffer());
};
const backup = await download();
assert.equal(hash(backup), hash(bytes));
assert.ifError((await bucket.remove([file])).error);
assert.ok((await bucket.download(file)).error);
assert.ifError((await bucket.upload(file, backup, { contentType: "text/plain" })).error);
assert.equal(hash(await download()), hash(bytes));
assert.ok((await outsider.storage.from("attachments").download(file)).error);
console.log("Storage recovery and outsider denial verified");

const browser = await chromium.launch();
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(20000);
    const button = name => page.getByRole("button", { name, exact: typeof name === "string" });
    await page.goto(site + "/login");
    await button("게스트로 둘러보기").click();
    await page.waitForURL(site + "/");
    await page.goto(site + "/dashboard");
    await button("내 업무").click();
    const task = page.getByRole("link", { name: /아이템 드랍/ });
    const href = await task.getAttribute("href");
    assert.match(href, /^\/kanban\?task=/);
    await task.click();
    await button("+ QA 항목 추가").click();
    await page.getByLabel("QA 항목 1", { exact: true }).fill("CI QA");
    await page.getByLabel("CI QA 통과").check();
    await button("저장").click();
    await button("저장").waitFor({ state: "hidden" });
    await page.goto(site + href);
    await page.getByLabel("CI QA 통과").waitFor();
    assert.ok(await page.getByLabel("CI QA 통과").isChecked());
    await button("취소").click();
    if (width === 390) await button("메뉴 열기").click();
    await button(/내 프로필/).click();
    await button("로그아웃").click();
    await page.getByRole("heading", { name: "로그인" }).waitFor();
    await page.close();
    console.log("Guest QA and logout verified at", width);
  }
} finally {
  await browser.close();
}
