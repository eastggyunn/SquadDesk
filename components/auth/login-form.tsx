"use client";

import { useEffect, useState } from "react";
import { useFormState } from "react-dom";
import { login } from "@/lib/supabase/auth-actions";
import { INITIAL_AUTH_FORM_STATE } from "@/lib/supabase/auth-form-state";
import { SpringyInput } from "./springy-input";
import { PasswordField } from "./password-field";
import { AuthSubmitButton } from "./auth-submit-button";
import { AuthErrorAlert } from "./auth-error-alert";

export function LoginForm({ redirectTo }: { redirectTo?: string }) {
  const [state, formAction] = useFormState(login, INITIAL_AUTH_FORM_STATE);
  // 제출이 실패해 돌아올 때마다(새 state 객체) 입력칸이 흔들린다.
  const [shakeKey, setShakeKey] = useState(0);
  useEffect(() => {
    if (state.error) setShakeKey((key) => key + 1);
  }, [state]);

  return (
    <form action={formAction} className="space-y-3">
      {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}

      <SpringyInput id="email" name="email" type="email" required autoComplete="email" label="이메일" shakeKey={shakeKey} />

      <PasswordField id="password" name="password" required autoComplete="current-password" label="비밀번호" shakeKey={shakeKey} />

      <AuthErrorAlert message={state.error} />

      <AuthSubmitButton label="로그인" pendingLabel="로그인 중..." />
    </form>
  );
}
