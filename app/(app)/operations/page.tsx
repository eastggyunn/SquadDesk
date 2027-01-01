import Link from "next/link";
import { redirect } from "next/navigation";
import { Activity, Mail, HardDrive, Webhook } from "lucide-react";
import { operationsData, period } from "@/lib/supabase/operations";
import { health, issues, jobs, type Summary } from "@/lib/operations";

export const dynamic = "force-dynamic";
const display = {
  mail: {label:"알림 메일", unit:"알림", icon:Mail, help:"발송 설정과 예약 로그를 확인하세요. 미확정·격리 배치는 발송사 기록과 대조한 뒤 중복 전송 위험을 먼저 확인하세요."},
  cleanup: {label:"파일 정리", unit:"파일", icon:HardDrive, help:"대기 건수와 대기 시간을 다음 실행과 비교하세요. 격리 항목은 원본 참조와 저장 경로, 실패는 저장소 연결과 권한을 확인하세요."},
  webhook: {label:"GitHub 웹훅", unit:"등록 빌드", icon:Webhook, help:"GitHub App의 Recent Deliveries에서 실패 시각의 응답을 확인하세요. 설치 상태와 저장소 연결을 점검한 뒤 중복 등록 여부를 확인하세요."},
};
const colors = { 정상:"text-emerald-400", 주의:"text-amber-400", 실패:"text-rose-400", 미확인:"text-zinc-400" };
function stamp(date:string | number | null) {
  return date === null ? "기록 없음" : new Date(date).toLocaleString("ko-KR", {timeZone:"Asia/Seoul", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit"});
}

function JobCard({summary, now, days}: {summary:Summary; now:number; days:number}) {
  const {job, last, success, history} = summary;
  const {state, next, missed} = health(summary, now);
  const {label, icon:Icon, unit, help} = display[job];
  const valid = last && last.issue !== "collection" ? last : null;
  const minutes = valid?.oldest_at ? Math.max(0, Math.floor((now - Date.parse(valid.oldest_at)) / 60000)) : null;
  const counts = [
    [unit, valid?.processed], ...(job === "mail" ? [["발송 확인", valid?.sent]] : []),
    ["대기", valid?.pending], ["미확정", valid?.uncertain], ["격리", valid?.quarantined], ["실패", valid?.failed],
  ];
  return <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 sm:p-5">
    <h2 className="flex items-center gap-2 font-semibold text-zinc-100"><Icon className="h-4 w-4" />{label}
      <span className={"ml-auto text-sm " + colors[state]}>{state}{missed ? " · 예약 누락" : ""}</span>
    </h2>
    <dl className="grid gap-2 text-xs sm:grid-cols-3">
      {[["마지막 실행",stamp(last?.ran_at ?? null)], ["마지막 성공",stamp(success)], ["다음 실행",next ? stamp(next) : "이벤트 수신 시"]].map(([key,value]) =>
        <div key={key}><dt className="text-zinc-400">{key}</dt><dd className="mt-1 text-sm text-zinc-200">{value}</dd></div>)}
    </dl>
    <dl className="grid grid-cols-3 gap-2 sm:flex">
      {counts.map(([key,value]) => <div key={key} className="flex-1 rounded-xl bg-zinc-800/50 px-3 py-2">
        <dt className="text-xs text-zinc-400">{key}</dt><dd className="text-lg font-semibold tabular-nums">{value ?? "—"}</dd>
      </div>)}
    </dl>
    <div className="space-y-1 text-xs leading-5 text-zinc-400">
      {job === "mail" && <p>발송 확인은 메일 수, 대기·미확정·격리는 배치 수입니다. 실패는 이번 실행의 오류 수입니다.</p>}
      {job !== "webhook" && <p>최장 대기 {minutes === null ? "—" : Math.floor(minutes/60) + "시간 " + minutes%60 + "분"} · 마지막 집계 기준</p>}
      {last?.issue && <p>{issues[last.issue]}</p>}
      {(!last || last.issue === "collection") && <p>실행 기록과 지표 수집 연결을 먼저 확인하세요.</p>}
      {missed && <p>예약 실행 로그와 인증 설정을 확인하세요.</p>}
    </div>
    <details className="text-sm">
      <summary className="cursor-pointer text-cyan-400">{days}일 이력 및 복구 절차 · 최근 {history.length}건</summary>
      <p className="my-3 leading-6 text-zinc-300">{help}</p>
      {history.map(row => <div key={row.id} className="space-y-1 border-t border-zinc-800 py-3 text-xs text-zinc-400">
        <p>{stamp(row.ran_at)} · {row.issue ? issues[row.issue] : "처리 완료"}</p>
        {row.issue !== "collection" && <p>{unit} {row.processed} {job === "mail" && "· 발송 확인 " + row.sent} · 대기 {row.pending} · 미확정 {row.uncertain} · 격리 {row.quarantined} · 실패 {row.failed}</p>}
        <p className="break-all font-mono">ID {row.id}</p>
      </div>)}
    </details>
  </section>;
}

export default async function OperationsPage({searchParams}: {searchParams:Promise<{days?:string}>}) {
  const days = period((await searchParams).days);
  const result = await operationsData(days);
  if (!result.allowed) redirect("/dashboard");
  const now = Date.now();
  const summaries = result.data ?? jobs.map(job => ({job, last:null, success:null, history:[]}));
  return <div className="mx-auto max-w-4xl space-y-4 pb-8">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-xl font-semibold"><Activity className="h-5 w-5 text-cyan-400" />서비스 운영 상태</h1>
      <nav className="flex gap-1 rounded-xl border border-zinc-800 p-1" aria-label="이력 기간">
        {[1,7,30].map(d => <Link key={d} href={"/operations?days=" + d} aria-current={days === d ? "page" : undefined}
          className="rounded-lg px-3 py-1.5 text-xs text-zinc-400 aria-[current=page]:bg-zinc-700 aria-[current=page]:text-zinc-50">{d}일</Link>)}
      </nav>
    </div>
    <p className="text-sm text-zinc-400">한국 시간 · 매일 오전 9시 예약, 2시간 유예 · 서비스별 최대 50건 · 조회 전용</p>
    {!result.data && <p role="alert" className="text-sm text-amber-400">지표를 불러올 수 없어요. 수집 서버와 DB 연결을 확인하세요.</p>}
    {summaries.map(summary => <JobCard key={summary.job} summary={summary} days={days} now={now} />)}
  </div>;
}
