import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./schema";

const queue = "guest_attachment_cleanup";

export async function cleanGuestAttachments(db: SupabaseClient<Database>) {
  const { data, error } = await db.rpc("pending_attachment_cleanup", {});
  if (error) throw error;
  const valid: typeof data = [];
  const invalid: string[] = [];
  const referenced: string[] = [];
  for (const row of data) {
    const [project, id, file, ...rest] = row.storage_path.split("/");
    if (row.in_use) referenced.push(row.attachment_id);
    else if (project !== row.project_id || id !== row.attachment_id || !file ||
      file === "." || file === ".." || /[^A-Za-z0-9._-]/.test(file) || rest.length) {
      invalid.push(row.attachment_id);
    } else valid.push(row);
  }

  // 한 번에 100개씩 요청해 URL 길이를 제한한다. 격리된 항목은 운영자가 대조할 때까지 보존한다.
  const now = new Date().toISOString();
  for (const [ids, reason] of [[invalid, "invalid_path"], [referenced, "in_use"]] as const) {
    for (let i = 0; i < ids.length; i += 100) {
      const held = await db.from(queue).update({ quarantined_at: now, quarantine_reason: reason })
        .in("attachment_id", ids.slice(i, i + 100));
      if (held.error) throw held.error;
    }
  }
  let processed = 0;
  let failed = 0;
  for (let i = 0; i < valid.length; i += 100) {
    const batch = valid.slice(i, i + 100);
    // Storage 삭제는 멱등이다. 응답 유실이나 DB 확인 실패 시 같은 경로로 다시 시도한다.
    const removed = await db.storage.from("attachments").remove(batch.map(row => row.storage_path));
    if (removed.error) {
      failed += batch.length;
      continue;
    }
    const ack = await db.rpc("ack_attachment_cleanup", { p_ids: batch.map(row => row.attachment_id) });
    const unconfirmed = ack.error ? batch.length : ack.data;
    failed += unconfirmed;
    processed += batch.length - unconfirmed;
  }
  const pending = await db.from(queue).select("queued_at", { count: "exact" })
    .is("quarantined_at", null).order("queued_at").limit(1);
  if (pending.error) throw pending.error;
  if (pending.count === null) throw new Error("첨부 정리 잔여 건수 확인 실패");
  const oldest = pending.data[0]?.queued_at;
  return {
    processed, failed, quarantined: invalid.length + referenced.length, remaining: pending.count,
    oldestWaitSeconds: oldest ? Math.max(0, Math.floor((Date.now() - Date.parse(oldest)) / 1000)) : 0,
  };
}
