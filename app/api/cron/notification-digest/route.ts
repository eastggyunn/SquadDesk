import { recordRun } from "@/lib/operations";
import { createHash, timingSafeEqual } from "node:crypto";
import { cleanGuestAttachments } from "@/lib/supabase/attachment-cleanup";
import { NextResponse, type NextRequest } from "next/server";
import type { NotificationDigestBatchRow, NotificationDigestRow } from "@/lib/supabase/schema";
import { tryCreateServiceSupabaseClient } from "@/lib/supabase/service";
import { describeNotification, notificationHref } from "@/lib/notifications";

// 매일 Vercel Cron(vercel.json, 00:00 UTC = 오전 9시 KST)이 부른다.
// 1) 내일 마감인 작업의 담당자에게 task_due_soon 알림을 만들고
// 2) 아직 안 읽고 메일로도 안 보낸 최근 알림을 받는 사람별로 한 통씩 묶어 Resend 배치로 보낸 뒤
// 3) 보낸 알림만 emailed_at을 찍는다 — 전송 결과가 불확실한 배치는 재시도 조건을 확인한다.
export const dynamic = "force-dynamic";

const MAX_ITEMS_PER_EMAIL = 20;
const RESEND_BATCH_SIZE = 100;
const BATCH_LEASE_MS = 2 * 60 * 1000;
const RESEND_KEY_LIFETIME_MS = 24 * 60 * 60 * 1000;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderDigest(rows: NotificationDigestRow[], siteUrl: string): { subject: string; html: string } {
  const shown = rows.slice(0, MAX_ITEMS_PER_EMAIL);
  const items = shown
    .map((row) => {
      const text = describeNotification({
        kind: row.kind,
        actorName: row.actor_name,
        taskTitle: row.task_title,
        bugTitle: row.bug_title,
        buildName: row.build_name,
        channelName: row.channel_name,
        detail: row.detail,
      });
      const href = notificationHref({
        projectId: row.project_id,
        taskId: row.task_id,
        bugId: row.bug_id,
        buildId: row.build_id,
        channelId: row.channel_id,
      });
      const url = href ? `${siteUrl}${href}` : siteUrl;
      return `<li style="margin:0 0 14px">
  <a href="${escapeHtml(url)}" style="color:#0e7490;text-decoration:none;font-weight:600">${escapeHtml(text)}</a>
  <div style="color:#71717a;font-size:12px;margin-top:2px">${escapeHtml(row.project_name)}</div>
  ${row.excerpt ? `<div style="color:#3f3f46;font-size:13px;margin-top:4px">${escapeHtml(row.excerpt)}</div>` : ""}
</li>`;
    })
    .join("");
  const rest = rows.length - shown.length;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Pretendard',sans-serif;max-width:560px;color:#18181b">
  <p style="font-size:15px">${escapeHtml(rows[0].recipient_name)}님, 읽지 않은 알림이 ${rows.length}건 있습니다.</p>
  <ul style="padding-left:18px">${items}</ul>
  ${rest > 0 ? `<p style="color:#71717a;font-size:13px">외 ${rest}건은 앱에서 확인하세요.</p>` : ""}
  <p><a href="${escapeHtml(siteUrl)}" style="color:#0e7490">SquadDesk 열기</a></p>
  <p style="color:#a1a1aa;font-size:12px">알림 종류별 메일 수신은 앱 상단 종 아이콘 › 설정에서 바꿀 수 있습니다.</p>
</div>`;
  return { subject: `[SquadDesk] 읽지 않은 알림 ${rows.length}건`, html };
}

/** 결과를 응답하면서 같은 내용을 한 줄 로그로 남긴다 — Vercel Logs에서 매일 실행 결과를 확인하려고. */
function respond(body: Record<string, unknown>, status = 200) {
  (status === 200 ? console.log : console.error)(`[notification-digest] ${status} ${JSON.stringify(body)}`);
  return NextResponse.json(body, { status });
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const expected = Buffer.from("Bearer " + cronSecret);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (!cronSecret || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return respond({ error: "unauthorized" }, 401);
  }

  const supabase = tryCreateServiceSupabaseClient();
  if (!supabase) {
    return respond({ error: "SUPABASE_SERVICE_ROLE_KEY가 설정되지 않았습니다." }, 500);
  }

  const [dueSoon, purged] = await Promise.all([
    Promise.resolve(supabase.rpc("generate_due_soon_notifications")).catch(() => ({error:true, data:null})),
    Promise.resolve(supabase.rpc("purge_stale_guests")).catch(() => ({error:true, data:null})),
  ]);
  let guestFiles: Awaited<ReturnType<typeof cleanGuestAttachments>> | undefined;
  try {
    guestFiles = await cleanGuestAttachments(supabase);
  } catch {
    console.error("[notification-digest] Guest attachment cleanup will retry");
  }
  const results = {
    dueSoon: dueSoon.error ? "failed" : dueSoon.data,
    guestPurge: purged.error ? "failed" : purged.data,
    guestFiles: guestFiles ?? { error: "첨부 정리 실패. 다음 실행에서 재시도합니다." },
  };
  if (guestFiles?.remaining || guestFiles?.quarantined) {
    console.warn("[notification-digest] Attachment queue", guestFiles);
  }
  const otherFailures = Boolean(dueSoon.error || purged.error || !guestFiles || guestFiles.failed);

  await recordRun(supabase, "cleanup", guestFiles?.processed ?? 0, (guestFiles?.failed ?? 1) + Number(!!purged.error));
  try {
    return await runMail(supabase, request, results, otherFailures, Number(!!dueSoon.error));
  } catch {
    await recordRun(supabase, "mail", 0, 1);
    return respond({...results, email:{error:"processing"}}, 500);
  }
}

async function runMail(supabase: NonNullable<ReturnType<typeof tryCreateServiceSupabaseClient>>,
  request: NextRequest, results: Record<string, unknown>, otherFailures:boolean, dueFailures:number) {
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFICATION_EMAIL_FROM;
  if (!resendKey || !from) {
    await recordRun(supabase, "mail", 0, dueFailures, "disabled");
    return respond({ ...results, email: { skipped: "메일 환경 변수 미설정" } }, otherFailures ? 500 : 200);
  }

  const [digest, queued, held] = await Promise.all([
    supabase.rpc("list_notification_digest"),
    supabase.from("notification_digest_batches").select("*").is("review_at", null).order("created_at"),
    supabase.from("notification_digest_batches").select("id", { count: "exact", head: true }).not("review_at", "is", null),
  ]);
  if (digest.error || queued.error || held.error) {
    throw Error("digest lookup");
  }

  const rows = digest.data ?? [];
  const batchQueue = queued.data ?? [];
  const claimedIds = new Set(batchQueue.flatMap((batch) => batch.notification_ids));
  const userIds = new Map<string, string[]>();
  const byId = new Map(rows.map((row) => [row.notification_id, row]));
  for (const row of rows) {
    if (claimedIds.has(row.notification_id)) continue;
    const ids = userIds.get(row.user_id);
    if (ids) ids.push(row.notification_id);
    else userIds.set(row.user_id, [row.notification_id]);
  }

  let failures = 0;
  let unconfirmed = 0;
  let sentCount = 0;
  const groups = Array.from(userIds.values());
  for (let start = 0; start < groups.length; start += RESEND_BATCH_SIZE) {
    const { data, error } = await supabase.rpc("claim_notification_digest_batch", {
      p_ids: groups.slice(start, start + RESEND_BATCH_SIZE).flat(),
    });
    if (error) failures++;
    else batchQueue.push(...(data ?? []));
  }

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin).replace(/\/$/, "");
  let emailed = 0;
  let reviewPending = held.count ?? 0;
  for (const batch of batchQueue) {
    try {
      const sent = await sendDigestBatch(supabase, batch, byId, { resendKey, from, siteUrl, onSent: count => { sentCount += count; } });
      if (sent === "review") reviewPending++;
      else if (sent === "uncertain") unconfirmed++;
      else emailed += sent;
    } catch {
      failures++;
    }
  }

  const failed = failures + dueFailures;
  await recordRun(supabase, "mail", emailed, failed, failed ? "processing" : unconfirmed ? "uncertain" : null, sentCount);
  return respond({ ...results, email: { emailed, sentCount, reviewPending, unconfirmed, failures } },
    otherFailures || failures || unconfirmed ? 500 : 200);
}

async function sendDigestBatch(
  supabase: NonNullable<ReturnType<typeof tryCreateServiceSupabaseClient>>,
  batch: NotificationDigestBatchRow,
  byId: Map<string, NotificationDigestRow>,
  options: { resendKey: string; from: string; siteUrl: string; onSent:(count:number) => void }
): Promise<number | "review" | "uncertain"> {
  const now = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + BATCH_LEASE_MS).toISOString();
  const lease = await supabase.from("notification_digest_batches").update({ lease_until: leaseUntil })
    .eq("id", batch.id).is("review_at", null).or(`lease_until.is.null,lease_until.lt.${now}`).select("*").maybeSingle();
  if (lease.error) throw new Error(lease.error.message);
  if (!lease.data) return 0;
  const current = lease.data;

  async function finish(ids: string[]) {
    const { data, error } = await supabase.rpc("finish_notification_digest_batch", {
      p_id: batch.id,
      p_sent_ids: ids,
      p_lease_until: leaseUntil,
    });
    if (error || !data) throw new Error(error?.message ?? "발송 결과를 저장하지 못했습니다.");
    return ids.length;
  }

  try {
    const pending = await supabase.rpc("filter_pending_notification_digest_ids", { p_ids: current.notification_ids });
    if (pending.error) throw new Error(pending.error.message);
    const groups = new Map<string, NotificationDigestRow[]>();
    for (const id of pending.data ?? []) {
      const row = byId.get(id);
      if (!row) continue;
      const group = groups.get(row.user_id);
      if (group) group.push(row);
      else groups.set(row.user_id, [row]);
    }
    const eligible = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, group]) =>
      group.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.notification_id.localeCompare(b.notification_id))
    );

    if (!eligible.length && !current.attempted_at) return await finish([]);

    const payload = JSON.stringify(eligible.map((group) => ({
      from: options.from, to: group[0].email, ...renderDigest(group, options.siteUrl),
    })));
    const hash = createHash("sha256").update(payload).digest("hex");
    if (current.attempted_at) {
      const age = Date.now() - Date.parse(current.attempted_at);
      const reason = !eligible.length ? "ineligible"
        : current.payload_hash !== hash ? "payload_changed"
        : !Number.isFinite(age) || age < 0 || age >= RESEND_KEY_LIFETIME_MS - BATCH_LEASE_MS ? "expired" : null;
      if (reason) {
        const review = await supabase.from("notification_digest_batches")
          .update({ review_at: now, review_reason: reason })
          .eq("id", batch.id).eq("lease_until", leaseUntil).select("id").single();
        if (review.error) throw new Error(review.error.message);
        console.warn("[notification-digest] Review required", batch.id, reason);
        return "review";
      }
    }

    const attempt = await supabase.from("notification_digest_batches")
      .update({ attempted_at: current.attempted_at ?? now, payload_hash: hash })
      .eq("id", batch.id).eq("lease_until", leaseUntil).select("id").single();
    if (attempt.error) throw new Error(attempt.error.message);

    const response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.resendKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `squaddesk-digest/${batch.id}`,
      },
      body: payload,
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response) return "uncertain";
    if (!response.ok) {
      // A rejected first request is safe to retry after settings or rate limits are fixed.
      if (!current.attempted_at && response.status >= 400 && response.status < 500 &&
        response.status !== 408 && response.status !== 409) {
        const reset = await supabase.from("notification_digest_batches")
          .update({ attempted_at: null, payload_hash: null }).eq("id", batch.id).eq("lease_until", leaseUntil);
        if (reset.error) throw new Error(reset.error.message);
        throw new Error("rejected");
      }
      return "uncertain";
    }
    const confirmed = await finish(eligible.flat().map((row) => row.notification_id)).catch(() => null);
    if (confirmed === null) return "uncertain";
    options.onSent(eligible.length);
    return confirmed;
  } finally {
    const release = await supabase.from("notification_digest_batches")
      .update({ lease_until: null }).eq("id", batch.id).eq("lease_until", leaseUntil);
    if (release.error) console.error("[notification-digest] Batch lease release failed", batch.id, release.error.code);
  }
}
