"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkPlus, Pencil, Trash2 } from "lucide-react";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { invalidCondition, sameConditions, type Criteria, type SavedFilter } from "@/lib/personal-filters";
import { isImeComposing } from "@/lib/ime";
import { AnchoredPopover } from "./anchored-popover";
import { Switch } from "./switch";
import { primaryButtonSm, secondaryButtonSm } from "./button-styles";

type Props<T extends Criteria> = {
  projectId: string | null;
  screen: SavedFilter["screen"];
  owners: string[];
  sprints?: string[];
  presets: {name:string; criteria:T}[];
  current: T;
  apply: (criteria:T) => void;
};

export function PersonalFilters<T extends Criteria>(props: Props<T>) {
  const user = useCurrentUser();
  const remote = isSupabaseConfigured();
  if (remote && (!user.id || !props.projectId)) return null;
  return <FilterMenu key={[user.id, props.projectId, props.screen].join(":")} {...props} userId={user.id ?? "demo"} remote={remote} />;
}

function FilterMenu<T extends Criteria>({projectId, screen, owners, sprints = [], current, presets, apply, userId, remote}:
  Props<T> & {userId:string; remote:boolean}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"list" | "save" | "delete" | null>(null);
  const [items, setItems] = useState<SavedFilter[]>([]);
  const [active, setActive] = useState<{name:string; criteria:Criteria; id?:string}>();
  const [editing, setEditing] = useState<SavedFilter>();
  const [name, setName] = useState("");
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const storage = "squaddesk-demo-filter:" + userId + ":" + screen;
  const invalid = (value: Criteria) => invalidCondition(value, owners, sprints);
  const dirty = active && !sameConditions(active.criteria, current);

  useEffect(() => {
    let live = true;
    setPending(true);
    void (async () => {
      if (!remote) return JSON.parse(localStorage.getItem(storage) ?? "[]") as SavedFilter[];
      const {data, error} = await getBrowserSupabaseClient().from("personal_filters").select("*")
        .eq("project_id", projectId!).eq("user_id", userId).eq("screen", screen).order("name");
      if (error) throw error;
      return data;
    })().then(data => { if (live) {setItems(data); setError("");} })
      .catch(() => {if (live) setError("내 필터를 불러오지 못했어요.");})
      .finally(() => {if (live) setPending(false);});
    return () => {live = false;};
  }, [projectId, screen, userId, remote, storage, reload]);

  function edit(row?: SavedFilter) {
    setEditing(row);
    setReplace(!!row && !!invalid(row.criteria));
    setName(row?.name ?? "");
    setMode("save");
    setError("");
  }

  async function save() {
    if (pending) return;
    const remove = mode === "delete";
    const title = name.trim();
    const criteria = editing && !replace ? editing.criteria : current;
    if (!remove && (!title || invalid(criteria))) return setError(invalid(criteria) || "이름을 입력해 주세요.");
    if (!remove && items.some(i => i.id !== editing?.id && i.name.toLowerCase() === title.toLowerCase()))
      return setError("같은 이름의 필터가 있어요.");
    setPending(true);
    try {
      let saved: SavedFilter;
      if (remote) {
        const table = getBrowserSupabaseClient().from("personal_filters");
        const query = editing ? (remove ? table.delete() : table.update({name:title, criteria}))
          .eq("id", editing.id).eq("updated_at", editing.updated_at)
          : table.insert({project_id:projectId!, screen, name:title, criteria});
        const {data, error} = await query.select().single();
        if (error) throw error;
        saved = data;
      } else {
        saved = {id:editing?.id ?? crypto.randomUUID(), user_id:userId, project_id:"demo", screen,
          name:title, criteria, updated_at:new Date().toISOString()};
      }
      const next = items.filter(i => i.id !== saved.id);
      if (!remove) next.push(saved);
      if (!remote) localStorage.setItem(storage, JSON.stringify(next));
      setItems(next.sort((a,b) => a.name.localeCompare(b.name)));
      if (!editing || active?.id === editing.id || (!remove && replace)) setActive(remove ? undefined : saved);
      setMode("list");
      setError("");
    } catch (e) {
      setError((e as {code?:string})?.code === "23505" ? "같은 이름의 필터가 있어요." : "저장하지 못했어요. 최신 목록과 조건을 확인해 주세요.");
    } finally { setPending(false); }
  }

  return <div className="flex flex-wrap items-center gap-1.5">
    <button ref={anchor} className={secondaryButtonSm} aria-expanded={!!mode} onClick={() => setMode(mode ? null : "list")}>
      <Bookmark className="h-4 w-4" />내 필터
    </button>
    <button className={secondaryButtonSm} disabled={pending} onClick={() => edit()}>
      <BookmarkPlus className="h-4 w-4" />현재 조건 저장
    </button>
    {active && <span className="max-w-48 truncate text-xs text-cyan-400">{active.name}{dirty ? " · 변경됨" : " · 적용 중"}</span>}
    {invalid(current) && <span role="alert" className="text-xs text-amber-400">{invalid(current)}</span>}
    <AnchoredPopover anchorRef={anchor} open={!!mode} onClose={() => setMode(null)} placement="bottom" widthClassName="w-80">
      <div className="space-y-3 p-2 text-sm text-zinc-200">
        <h3 className="font-semibold">{mode === "list" ? "내 필터" : mode === "delete" ? "필터 삭제" : editing ? "필터 수정" : "현재 조건 저장"}</h3>
        {mode === "list" ? <>
          <div className="flex flex-wrap gap-1">{presets.map(row => <button key={row.name} className={secondaryButtonSm}
            onClick={() => {apply(row.criteria); setActive(row); setMode(null);}}>{row.name}</button>)}</div>
          <div className="max-h-60 overflow-y-auto border-t border-zinc-800 pt-2">
            {!items.length && !error && <p className="py-2 text-xs text-zinc-400">{pending ? "불러오는 중…" : "저장한 조건이 여기에 표시됩니다."}</p>}
            {items.map(row => <div key={row.id} className="flex items-center gap-1 py-1">
              <button className="min-w-0 flex-1 rounded-lg p-1.5 text-left hover:bg-zinc-800 disabled:text-zinc-400" disabled={!!invalid(row.criteria)}
                onClick={() => {apply(row.criteria as T); setActive(row); setMode(null);}}>
                <span className="block truncate">{row.name}</span>
                {invalid(row.criteria) && <span className="text-xs text-amber-400">{invalid(row.criteria)}</span>}
              </button>
              <button className={secondaryButtonSm} aria-label={row.name + " 수정"} onClick={() => edit(row)}><Pencil className="h-3.5 w-3.5" /></button>
              <button className={secondaryButtonSm} aria-label={row.name + " 삭제"} onClick={() => {setEditing(row);setMode("delete");}}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>)}
          </div>
        </> : <>
          {mode === "delete" ? <p className="break-all">‘{editing?.name}’ 필터를 삭제할까요?</p> : <>
            <input autoFocus aria-label="필터 이름" placeholder="필터 이름" maxLength={40} value={name} onChange={e => setName(e.target.value)}
              onKeyDown={e => {if (e.key === "Enter" && !isImeComposing(e.nativeEvent)) {e.preventDefault(); void save();}}}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2" />
            {editing && <label className="flex items-center gap-2 text-xs"><Switch size="sm" checked={replace}
              label="현재 화면의 조건으로 교체" onChange={setReplace} />현재 화면의 조건으로 교체</label>}
          </>}
          <div className="flex justify-end gap-2">
            <button className={secondaryButtonSm} disabled={pending} onClick={() => {setMode("list"); setError("");}}>취소</button>
            <button className={primaryButtonSm} disabled={pending} onClick={() => void save()}>{mode === "delete" ? "삭제" : "저장"}</button>
          </div>
        </>}
        {error && <p role="alert" className="text-xs text-rose-400">{error} <button className="underline" onClick={() => {setMode("list");setReload(n=>n+1);}}>새로고침</button></p>}
      </div>
    </AnchoredPopover>
  </div>;
}
