"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { finishRecovery, requestRecovery, verifyRecovery } from "@/lib/supabase/password-recovery";
import { withRedirectTo } from "@/lib/supabase/redirect";
import { primaryButton, secondaryButton } from "@/components/ui/button-styles";
import { AuthInput } from "./auth-input";
import { AuthSubmitButton } from "./auth-submit-button";
import { AuthErrorAlert } from "./auth-error-alert";
import { PasswordField } from "./password-field";

const heading = "text-lg font-medium text-zinc-50";
const copy = "mt-2 text-sm leading-relaxed text-zinc-400";

function LoginLink({ destination }: { destination: string }) {
  return <Link className="mt-5 block text-center text-sm text-cyan-400 hover:underline" href={withRedirectTo("/login", destination)}>로그인으로 돌아가기</Link>;
}

export function ForgotPassword({ destination }: { destination: string }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds === 0) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  async function submit(form: FormData) {
    if (seconds) return;
    setError(null);
    const address = String(form.get("email") ?? "").trim();
    setEmail(address);
    const result = await requestRecovery(address, destination).catch(() => "failed");
    if (result === "sent" || result === "wait") {
      setSent(true);
      setSeconds(60);
    } else {
      setError(result === "invalid" ? "이메일 주소를 확인해 주세요." : result === "unavailable"
        ? "현재 복구 메일을 보낼 수 없습니다. 관리자에게 설정을 확인해 주세요."
        : "메일 요청에 실패했습니다. 연결을 확인하고 다시 시도해 주세요.");
    }
  }
  return (
    <div>
      <h1 className={heading}>비밀번호 찾기</h1>
      <p className={copy}>가입할 때 사용한 이메일로 비밀번호 재설정 링크를 보내드립니다.</p>
      <form action={submit} className="mt-6 space-y-4">
        <AuthInput id="email" name="email" type="email" label="이메일" required autoComplete="email" maxLength={254}
          value={email} onChange={e => setEmail(e.target.value)} />
        {sent && <p role="status" className="text-sm leading-relaxed text-zinc-300">가입한 이메일이라면 안내 메일이 도착해요. 이 브라우저에서 가장 최근 메일의 링크를 열어 주세요. 메일이 보이지 않으면 스팸함을 확인하거나 잠시 후 다시 요청해 주세요.</p>}
        <AuthErrorAlert message={error} />
        <AuthSubmitButton label={seconds ? "다시 요청 (" + seconds + "초)" : sent ? "다시 요청" : "재설정 메일 보내기"}
          pendingLabel="요청 중..." disabled={seconds > 0} />
      </form>
      <LoginLink destination={destination} />
    </div>
  );
}

export function ResetPassword({ destination }: { destination: string }) {
  const router = useRouter();
  const link = useRef<{ value: string; method: "code" | "hash" } | null>(null);
  const [ticket, setTicket] = useState<{ flow: string; expires: number }>();
  const [state, setState] = useState<"loading" | "ready" | "expired" | "changed" | "cancelled" | "rejected">("loading");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (link.current) return;
    const fragment = new URLSearchParams(location.hash.slice(1));
    const code = fragment.get("code");
    const hash = fragment.get("token_hash");
    link.current = code ? { value: code, method: "code" } : { value: hash ?? "", method: "hash" };
    // 브라우저와 Next의 경로를 함께 정리해 서버 액션 후에도 복구 코드가 남지 않게 한다.
    if (location.hash) router.replace(withRedirectTo("/reset-password", destination), {scroll: false});
    setState(link.current.value ? "ready" : "expired");
  }, [router, destination]);
  useEffect(() => {
    if (!ticket) return;
    const timeout = setTimeout(() => setState("expired"), Math.max(ticket.expires - Date.now(), 0));
    return () => clearTimeout(timeout);
  }, [ticket]);
  async function verify() {
    if (!link.current || busy) return;
    setBusy(true);
    const result = await verifyRecovery(link.current.value, destination, link.current.method).catch(() => null);
    link.current = null;
    if (result) setTicket(result);
    else setState("expired");
    setBusy(false);
  }
  async function finish(form: FormData | null) {
    if (!ticket || busy) return;
    setBusy(true);
    const result = await finishRecovery(ticket.flow, form).catch(() => ({ status: "expired" } as const));
    if (result.status === "invalid") setError("6자 이상으로 두 비밀번호를 동일하게 입력해 주세요.");
    else {
      setTicket(undefined);
      setState(result.status);
    }
    setBusy(false);
  }
  if (state === "loading") return <p role="status" className={copy}>복구 링크 확인 중…</p>;
  if (state !== "ready") return (
    <div>
      <h1 className={heading}>{state === "changed" ? "비밀번호 변경 완료" : "재설정 메일 다시 요청"}</h1>
      <p role="status" className={copy}>{state === "changed" ? "새 비밀번호로 다시 로그인해 주세요."
        : state === "cancelled" ? "비밀번호 변경을 취소했습니다."
        : state === "rejected" ? "변경할 수 없는 비밀번호입니다. 새 링크에서 다른 비밀번호로 시도해 주세요."
        : "링크가 만료되었거나 확인할 수 없어요. 요청한 브라우저에서 가장 최근 메일의 링크를 열거나 다시 요청해 주세요."}</p>
      {state !== "changed" && <Link className={"mt-5 w-full " + primaryButton} href={withRedirectTo("/forgot-password", destination)}>다시 요청하기</Link>}
      <LoginLink destination={destination} />
    </div>
  );
  return (
    <div>
      <h1 className={heading}>비밀번호 재설정</h1>
      {ticket ? (
        <form className="mt-5 space-y-4" action={finish}>
          <p className={copy}>10분 안에 새 비밀번호를 입력해 주세요.</p>
          <PasswordField id="password" name="password" minLength={6} required autoComplete="new-password" label="새 비밀번호" showStrength />
          <PasswordField id="confirm" name="confirm" minLength={6} required autoComplete="new-password" label="새 비밀번호 확인" />
          <AuthErrorAlert message={error} />
          <AuthSubmitButton label="비밀번호 변경" pendingLabel="변경 중..." disabled={busy} />
          <button type="button" disabled={busy} className={"w-full " + secondaryButton} onClick={() => void finish(null)}>취소</button>
        </form>
      ) : (
        <>
          <p className={copy}>직접 요청한 메일이라면 계속해 주세요. 링크는 한 번만 사용할 수 있습니다.</p>
          <form action={verify} className="mt-6"><AuthSubmitButton label="복구 링크 확인" pendingLabel="확인 중..." disabled={busy} /></form>
          <LoginLink destination={destination} />
        </>
      )}
    </div>
  );
}
