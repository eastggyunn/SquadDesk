"use client";

import { useActionState } from "react";
import { login } from "@/lib/supabase/auth-actions";
import { INITIAL_AUTH_FORM_STATE } from "@/lib/supabase/auth-form-state";
import { AuthInput } from "./auth-input";
import { PasswordField } from "./password-field";
import { AuthSubmitButton } from "./auth-submit-button";
import { AuthErrorAlert } from "./auth-error-alert";

export function LoginForm({ redirectTo }: { redirectTo?: string }) {
  const [state, formAction] = useActionState(login, INITIAL_AUTH_FORM_STATE);

  return (
    <form action={formAction} className="space-y-3">
      {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}

      <AuthInput id="email" name="email" type="email" required autoComplete="email" label="이메일" />

      <PasswordField id="password" name="password" required autoComplete="current-password" label="비밀번호" />

      <AuthErrorAlert message={state.error} />

      <AuthSubmitButton label="로그인" pendingLabel="로그인 중..." />
    </form>
  );
}
