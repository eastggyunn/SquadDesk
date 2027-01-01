import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/schema";

export const jobs = ["mail","cleanup","webhook"] as const;
export type Job = typeof jobs[number];
export const issues = {
  disabled:"메일 발송 설정 없음", processing:"처리 오류", invalid_payload:"이벤트 형식 오류", collection:"지표 수집 오류",
  uncertain:"메일 발송 결과 미확정",
};
type Issue = keyof typeof issues;
type Run = {
  id:string; ran_at:string; processed:number; sent:number; pending:number;
  uncertain:number; quarantined:number; failed:number; oldest_at:string | null; issue:Issue | null;
};
export type Summary = {job:Job; last:Run | null; success:string | null; history:Run[]};

export function isOperator(user: {id:string; isGuest:boolean} | null) {
  if (!user?.id || user.isGuest) return false;
  return (process.env.SQUADDESK_OPERATOR_IDS ?? "").split(",").some(id => id.trim() === user.id);
}

export async function recordRun(client: SupabaseClient<Database>, job:Job, processed:number,
  failed = 0, issue:Issue | null = failed ? "processing" : null, sent = 0) {
  try {
    const {error} = await client.rpc("record_service_run", {
      p_job:job, p_processed:processed, p_sent:sent, p_failed:failed, p_issue:issue,
    });
    if (error) throw error;
  } catch {
    console.error("[operations] collection unavailable", job);
  }
}

function timestamp(value:unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw Error("timestamp");
  return new Date(value).toISOString();
}
function count(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw Error("counter");
  return value;
}
function parseRun(row:Run): Run {
  if (typeof row.id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.id) ||
    (row.issue !== null && (typeof row.issue !== "string" || !Object.hasOwn(issues,row.issue)))) throw Error("metrics");
  return {
    id:row.id, ran_at:timestamp(row.ran_at), issue:row.issue,
    processed:count(row.processed), sent:count(row.sent), failed:count(row.failed), pending:count(row.pending),
    uncertain:count(row.uncertain), quarantined:count(row.quarantined),
    oldest_at:row.oldest_at === null ? null : timestamp(row.oldest_at),
  };
}

// 외부 응답에는 허용된 필드만 재구성한다. 형식이 깨진 지표는 성공으로 간주하지 않는다.
export function safeOverview(data:unknown): Summary[] | null {
  if (!Array.isArray(data)) return null;
  try {
    return jobs.map(job => {
      const row = data.find(r => r.job === job);
      if (!row || !Array.isArray(row.history)) throw Error("missing");
      return {job, last:row.last === null ? null : parseRun(row.last), success:row.success === null ? null : timestamp(row.success),
        history:row.history.slice(0,50).map(parseRun)};
    });
  } catch { return null; }
}

const day = 86400000;
export const grace = 2 * 3600000;
export function health({job,last}: Summary, now:number) {
  const today = Math.floor(now/day)*day;
  const expected = today - (now < today + grace ? day : 0);
  const next = job === "webhook" ? null : today + day;
  const missed = !!last && job !== "webhook" && Date.parse(last.ran_at) < expected;
  const state = !last || last.issue === "collection" ? "미확인"
    : missed || last.failed || last.issue === "processing" || last.issue === "invalid_payload" ? "실패"
    : last.uncertain || last.quarantined || last.issue === "disabled" || last.issue === "uncertain" ? "주의" : "정상";
  return {state, missed, next} as const;
}
