import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./schema";

export async function cleanGuestAttachments(db: SupabaseClient<Database>) {
  const queue = "guest_attachment_cleanup";
  const batchSize = 100;
  let processed = 0;
  let skipped = 0;
  let cursor = "";
  // Skip malformed rows without deleting them. Bound Storage calls per invocation.
  for (let batch = 0; batch < 5; batch++) {
    let query = db.from(queue).select("attachment_id, project_id, storage_path")
      .order("attachment_id").limit(batchSize);
    if (cursor) query = query.gt("attachment_id", cursor);
    const { data, error } = await query;
    if (error) throw error;
    if (!data.length) break;
    cursor = data[data.length - 1].attachment_id;
    const valid = data.filter(row => {
      const [project, id, file, ...rest] = row.storage_path.split("/");
      return project === row.project_id && id === row.attachment_id && file &&
        file !== "." && file !== ".." && !/[^A-Za-z0-9._-]/.test(file) && rest.length === 0;
    });
    skipped += data.length - valid.length;
    if (valid.length) {
      const removed = await db.storage.from("attachments").remove(valid.map(row => row.storage_path));
      if (removed.error) throw removed.error;
      const ack = await db.from(queue).delete().in("attachment_id", valid.map(row => row.attachment_id));
      if (ack.error) throw ack.error;
      processed += valid.length;
    }
    if (data.length < batchSize) break;
  }
  const { count, error } = await db.from(queue).select("attachment_id", { count: "exact", head: true });
  if (error) throw error;
  if (count === null) throw new Error("첨부 정리 잔여 건수 확인 실패");
  return { processed, skipped, remaining: count };
}
