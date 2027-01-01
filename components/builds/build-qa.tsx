"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, RefreshCw } from "lucide-react";
import { Select } from "@/components/ui/select";
import { primaryButtonSm, secondaryButtonSm, segmentedGroup, toolbarSelect } from "@/components/ui/button-styles";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { bugHref, taskHref } from "@/lib/notifications";
import { buildQaSource, type QaSource } from "@/lib/supabase/repositories/build-qa";
import { latest, qaCounts, qaState, relations, verdicts, type QaBuild, type QaCandidate, type QaItem, type Verdict } from "@/lib/build-qa";

type Props = {
  build: QaBuild;
  members: {id: string; name: string}[];
  demo?: QaSource;
};
const titles = { total: "전체", pending: "미확인", pass: "통과", recur: "재발", blocker: "미해결 Blocker" };
const itemTitle = (item: QaCandidate) => item.title + (item.label ? " · " + item.check_no + ". " + item.label : "");
const status = (row: QaItem) => latest(row) ? verdicts[latest(row)!.verdict] : "미확인";
const time = (value: string) => new Date(value).toLocaleString("ko-KR");

export function BuildQA({build, members, demo}: Props) {
  const source = useMemo(() => demo ?? buildQaSource(build.project_id, build.id), [demo, build.project_id, build.id]);
  const [earlier, setEarlier] = useState<Pick<QaBuild,"id"|"name"|"version_label">[]>([]);
  const [rows, setRows] = useState<QaItem[]>([]);
  const [preview, setPreview] = useState<QaCandidate[]>([]);
  const [prior, setPrior] = useState("");
  const [previous, setPrevious] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<QaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState(0);
  const [owner, setOwner] = useState("");
  const [severity, setSeverity] = useState("");
  const [result, setResult] = useState("");
  const [editing, setEditing] = useState("");
  const [verdict, setVerdict] = useState<Verdict>("pass");
  const [reason, setReason] = useState("");
  const [state, setState] = useState("");
  const name = (id: string | null) => {
    const match = members.find(m => m.id === id);
    if (!match) return id ? "이전 멤버" : "미배정";
    return members.some(m => m.id !== id && m.name === match.name)
      ? match.name + " · " + match.id.slice(-6) : match.name;
  };
  const counts = qaCounts(rows);
  const visible = rows.filter(r => (!owner || owner === (r.assignee ?? "none")) && (!state || state === r.status) &&
    (!severity || severity === r.severity) && (!result || result === qaState(r) || result === latest(r)?.verdict));

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      const items = await source.read(build.id);
      if (!active) return;
      const choices = items.length ? [] : await source.earlier();
      if (!active) return;
      setRows(items);
      setEarlier(choices);
    })().catch(() => {
      if (active) setError("QA 목록을 확인할 수 없어요. 접근 권한과 연결을 확인해 주세요.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [build.id, source, tick]);

  useEffect(() => {
    if (loading || rows.length || !prior) return;
    let active = true;
    source.read(prior).then(options => { if (active) setCandidates(options); })
      .catch(() => { if (active) setError("이전 검증 항목을 불러오지 못했어요."); });
    return () => { active = false; };
  }, [source, loading, rows.length, prior]);

  // 체크를 연속으로 바꿔도 후보 목록과 스크롤은 유지하고 최종 선택의 미리보기만 표시한다.
  useEffect(() => {
    if (loading || rows.length) return;
    let active = true;
    setPreviewing(true);
    const timer = setTimeout(() => {
      source.preview(previous).then(draft => { if (active) setPreview(draft); })
        .catch(() => { if (active) setError("미리보기를 만들지 못했어요. 새로고침 후 다시 선택해 주세요."); })
        .finally(() => { if (active) setPreviewing(false); });
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [source, loading, rows.length, previous]);

  async function save(item?: QaItem) {
    if (loading || saving || (!item && previewing)) return;
    setSaving(true);
    setNotice("");
    try {
      if (item) await source.review(item, verdict, reason.trim());
      else await source.confirm(previous, preview);
      setNotice(item ? "판정을 기록했어요. 원본 상태는 유지됩니다." : "목록을 확정했어요. 모든 항목은 미확인부터 시작합니다.");
    } catch (err) {
      const code = (err as {code?: string})?.code;
      if (code !== "40001" && code !== "23505") {
        setNotice("저장하지 못했어요. 프로젝트 권한과 연결을 확인한 뒤 다시 시도해 주세요.");
        return;
      }
      setNotice("다른 변경이 먼저 저장됐어요. 최신 목록과 이력을 확인하고 다시 결정해 주세요.");
    } finally {
      setSaving(false);
    }
    setEditing("");
    setLoading(true);
    setTick(n => n + 1);
  }

  return <section aria-label="빌드 QA" className="space-y-4 border-t border-zinc-800 p-4 text-sm text-zinc-200">
    <div className="flex flex-wrap items-center gap-2">
      <ClipboardCheck className="h-4 w-4 text-cyan-400" />
      <h3 className="font-semibold">{build.version_label} QA</h3>
      <span className="text-xs text-zinc-400 max-sm:order-last max-sm:w-full">{rows.length ? "목록 확정 · " + time(rows[0].confirmed_at) : "목록 미리보기"}</span>
      <button className={secondaryButtonSm + " ml-auto"} disabled={loading || saving || !!editing}
        onClick={() => {setNotice(""); if (error) {setPrior("");setPrevious([]);} setTick(n => n + 1);}}><RefreshCw className="h-3 w-3" />새로고침</button>
    </div>
    {build.expired_at && <p className="text-xs text-zinc-400">다운로드가 만료된 빌드입니다. QA 기록은 계속 사용할 수 있어요.</p>}
    {notice && <p role="status" className="text-sm text-cyan-300">{notice}</p>}
    {error ? <p role="alert">{error}</p> : loading ? <p role="status">목록 확인 중…</p> : !rows.length ? <>
      <p className="text-xs leading-5 text-zinc-400">확정하면 항목 이름과 순서가 고정됩니다. 이전 판정은 이력에만 남아요.</p>
      {!!earlier.length && <Select className={toolbarSelect + " max-w-full"} aria-label="이전 빌드 선택" value={prior}
        disabled={saving} onChange={id => {setCandidates([]); setPrior(id); setPrevious([]); setPreviewing(true);}}
        options={[{value:"", label:"이전 빌드에서 가져오기"}, ...earlier.map(b => ({value:b.id, label:b.version_label + " · " + b.name}))]} />}
      {prior && <div className="max-h-52 space-y-2 overflow-auto rounded-xl bg-zinc-800/40 p-3 text-xs">
        {!candidates.length && "이 빌드에는 확정된 목록이 없습니다."}
        {candidates.map(row => <label key={row.id} className="flex items-center gap-2 break-all">
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-cyan-500" disabled={saving} checked={previous.includes(row.id)} onChange={e => {
            setPreviewing(true);
            setPrevious(e.target.checked ? [...previous, row.id] : previous.filter(id => id !== row.id));
          }} />
          {status(row)} · {itemTitle(row)}
        </label>)}
      </div>}
      <ol className="divide-y divide-zinc-800">{preview.map((r, i) => <li key={i} className="break-all py-2">
        <span className="mr-2 text-xs text-cyan-400">{r.relations.map(v => relations[v]).join(" · ")}</span>{itemTitle(r)}
      </li>)}</ol>
      {previewing ? <p role="status" className="text-xs text-zinc-400">항목 확인 중…</p> :
        preview.length ? <button disabled={saving} className={primaryButtonSm} onClick={() => void save()}>검증 목록 확정 · {preview.length}건</button> :
        <p className="text-zinc-400">작업이나 스프린트를 연결하거나 이전 검증 항목을 선택해 주세요.</p>}
    </> : <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {(Object.keys(counts) as (keyof typeof counts)[]).map(key => <div key={key}
          className={"rounded-xl bg-zinc-800/50 px-3 py-2 max-sm:flex max-sm:items-center max-sm:justify-between " + (key === "blocker" ? "max-sm:col-span-2" : "")}>
          <dt className="text-xs text-zinc-400">{titles[key]}</dt>
          <dd className={"text-lg font-semibold tabular-nums sm:mt-1 " + (key === "blocker" && counts[key] ? "text-rose-400" : "")}>{counts[key]}</dd>
        </div>)}
      </dl>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Select className={toolbarSelect} aria-label="QA 담당자" value={owner} onChange={setOwner}
          options={[{value:"", label:"모든 담당자"}, ...[...new Set(rows.map(r => r.assignee))].map(id => ({value:id ?? "none", label:name(id)}))]} />
        <Select className={toolbarSelect} aria-label="QA 치명도" value={severity} onChange={setSeverity}
          options={[{value:"", label:"모든 치명도"}, ...["Blocker","High","Medium","Low"].map(value => ({value,label:value}))]} />
        <Select className={toolbarSelect} aria-label="QA 결과" value={result} onChange={setResult}
          options={Object.entries({"":"모든 결과", pending:"미확인", ...verdicts}).map(([value,label]) => ({value,label}))} />
        <Select className={toolbarSelect} aria-label="원본 상태" value={state} onChange={setState}
          options={[{value:"",label:"모든 상태"}, ...[...new Set(rows.map(r => r.status))].flatMap(value => value ? [{value,label:value}] : [])]} />
      </div>
      {!visible.length && <p className="text-zinc-400">해당 조건의 항목이 없어요.</p>}
      {visible.map(row => <article key={row.id} className="space-y-2 border-t border-zinc-800 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-40 flex-1">
            <p className="mb-1 text-xs text-zinc-400">{row.relations.map(v => relations[v]).join(" · ")} · {name(row.assignee)} {row.severity} {row.status ?? "원본 없음"}</p>
            {row.status ? <Link className="break-all hover:underline" href={row.source_type === "bug" ? bugHref(row.source_id) : taskHref(row.source_id)}>{itemTitle(row)} ↗</Link> : itemTitle(row)}
          </div>
          <span className="text-xs font-medium text-cyan-300">{status(row)}</span>
          <button className={secondaryButtonSm} disabled={saving} onClick={() => {
            setEditing(editing === row.id ? "" : row.id); setReason(""); setVerdict("pass"); setNotice("");
          }}>{editing === row.id ? "취소" : "판정"}</button>
        </div>
        {!!row.history.length && <details className="text-xs text-zinc-400">
          <summary className="cursor-pointer">판정 이력 {row.history.length}건 · {latest(row)?.reason || "상세 보기"}</summary>
          {row.history.map(h => <p key={h.build_id + ":" + h.revision} className="mt-2 break-all">{h.version} · {verdicts[h.verdict]} · {h.reviewer ? name(h.reviewer) : "이전 멤버"} · {time(h.reviewed_at)} {h.reason}</p>)}
        </details>}
        {editing === row.id && <div className="space-y-2 rounded-xl bg-zinc-800/40 p-3">
          <div className={segmentedGroup}>
            <SegmentedIndicator value={verdict} />
            {(Object.keys(verdicts) as Verdict[]).map(v => <button key={v} className="motion-segment relative rounded-lg px-3 py-1.5 text-xs text-zinc-400 aria-pressed:text-zinc-50"
              aria-pressed={v === verdict} disabled={saving} onClick={() => setVerdict(v)}>{verdicts[v]}</button>)}
          </div>
          <textarea aria-label="판정 사유" maxLength={500} rows={2} disabled={saving} value={reason} onChange={e => setReason(e.target.value)}
            placeholder={verdict === "pass" ? "사유 (선택)" : "사유를 입력해 주세요 (필수)"} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-sm" />
          <button className={primaryButtonSm} disabled={saving || (verdict !== "pass" && !reason.trim())} onClick={() => void save(row)}>판정 저장</button>
        </div>}
      </article>)}
    </>}
  </section>;
}
