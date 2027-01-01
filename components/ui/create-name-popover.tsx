"use client";

import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { X } from "lucide-react";
import { isImeComposing } from "@/lib/ime";
import { AnchoredPopover } from "./anchored-popover";
import { primaryButtonSm } from "./button-styles";

interface CreateNameProps {
  item: string;
  placeholder: string;
  names: string[];
  error?: string | null;
  onCreate: (name: string) => boolean | Promise<boolean>;
  onClose: () => void;
}

export function CreateNamePopover({ open, anchorRef, ...props }: CreateNameProps & {
  open: boolean;
  anchorRef: RefObject<HTMLButtonElement | null>;
}) {
  const pending = useRef(false);
  const close = () => { if (!pending.current) props.onClose(); };
  return (
    <AnchoredPopover open={open} anchorRef={anchorRef} onClose={close}
      placement="bottom" align="end" widthClassName="w-80" padded={false}>
      <CreateNameForm {...props} pending={pending} />
    </AnchoredPopover>
  );
}

function CreateNameForm({ item, placeholder, names, error, onCreate, onClose, pending }: CreateNameProps & {
  pending: RefObject<boolean>;
}) {
  const title = useId();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const trimmed = name.trim();
  const duplicate = !!trimmed && names.some(existing => existing.trim().toLowerCase() === trimmed.toLowerCase());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || duplicate || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailed(false);
    try {
      if (await onCreate(trimmed)) onClose();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <form role="dialog" aria-labelledby={title} aria-busy={saving} onSubmit={submit} className="p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <h2 id={title} className="text-sm font-semibold text-zinc-100">{item} 추가</h2>
        <button type="button" aria-label="닫기" disabled={saving} onClick={onClose}
          className="motion-icon-press -mr-1 rounded-lg p-1.5 text-zinc-400 hover:bg-surface-hover">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex items-stretch gap-2">
        <input data-initial-focus value={name} readOnly={saving} required placeholder={placeholder}
          aria-label={item + " 이름"} aria-invalid={duplicate || failed}
          onChange={event => { setName(event.target.value); setFailed(false); }}
          onKeyDown={event => {
            if (event.key === "Enter" && isImeComposing(event)) event.preventDefault();
          }}
          className="min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-base text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-cyan-500 md:text-sm" />
        <button type="submit" className={primaryButtonSm} disabled={!trimmed || duplicate || saving}>
          {saving ? "추가 중…" : "추가"}
        </button>
      </div>
      {(duplicate || failed) && (
        <p role="alert" className="mt-2 text-xs text-red-400">
          {duplicate ? "이미 사용 중인 이름입니다." : error || "추가하지 못했습니다. 다시 시도해 주세요."}
        </p>
      )}
    </form>
  );
}
