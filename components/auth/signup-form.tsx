"use client";

import { useActionState } from "react";
import { signup } from "@/lib/supabase/auth-actions";
import { INITIAL_AUTH_FORM_STATE } from "@/lib/supabase/auth-form-state";
import { AuthInput } from "./auth-input";
import { PasswordField } from "./password-field";
import { AuthSubmitButton } from "./auth-submit-button";
import { AuthErrorAlert } from "./auth-error-alert";

export function SignupForm({ redirectTo }: { redirectTo?: string }) {
  const [state, formAction] = useActionState(signup, INITIAL_AUTH_FORM_STATE);

  if (state.message) {
    return (
      <p className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2.5 text-sm text-cyan-300">
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}

      <AuthInput id="name" name="name" autoComplete="name" label="이름 (선택)" />

      <AuthInput id="email" name="email" type="email" required autoComplete="email" label="이메일" />

      <PasswordField id="password" name="password" required autoComplete="new-password" label="비밀번호" showStrength />

      <AuthErrorAlert message={state.error} />

      <AuthSubmitButton label="회원가입" pendingLabel="가입 처리 중..." />
    </form>
  );
}
