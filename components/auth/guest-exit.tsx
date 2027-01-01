"use client";

import { useState } from "react";
import { recoverySnapshot } from "@/lib/recovery/store";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { logout } from "@/lib/supabase/auth-actions";
import { leaveSession, prepareGuestExit } from "@/lib/supabase/session-boundary";

export function GuestExit({ destination = "/", expanded = false }: { destination?: string; expanded?: boolean }) {
  const [open, setOpen] = useState(expanded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"/signup" | "/login">();
  async function exit(path: "/signup" | "/login", confirmed = false) {
    if (busy) return;
    if (!confirmed && recoverySnapshot().length) return setPending(path);
    setPending(undefined);
    setBusy(true);
    const cancel = prepareGuestExit(path, destination);
    try {
      const result = await logout();
      if (result.error) setError(result.error);
      else leaveSession(path + "?redirectTo=" + encodeURIComponent(destination), true);
    } catch {
      setError("체험을 종료하지 못했습니다. 다시 시도해 주세요.");
    } finally { cancel(); setBusy(false); }
  }

  if (!open) return <button type="button" className="mt-2 text-sm text-cyan-400 underline" onClick={() => setOpen(true)}>회원가입 또는 로그인</button>;
  return <div className="mt-3 space-y-2 text-sm">
    <p>체험을 종료하면 이 공간에 다시 접속할 수 없고, 작성한 내용은 새 계정에 옮겨지지 않습니다.</p>
    <fieldset disabled={busy} className="flex flex-wrap gap-3">
      <button type="button" className="text-cyan-400 underline" onClick={() => exit("/signup")}>종료 후 회원가입</button>
      <button type="button" className="underline" onClick={() => exit("/login")}>기존 계정 로그인</button>
      <button type="button" onClick={() => setOpen(false)}>취소</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <DeleteConfirmModal open={Boolean(pending)} description="저장 복구함의 내용을 버리고 체험을 종료할까요?"
      helperText="저장하지 못한 내용은 새 계정으로 이전되지 않습니다." confirmLabel="버리고 종료"
      onCancel={() => setPending(undefined)} onConfirm={() => pending && void exit(pending, true)} />
  </div>;
}
