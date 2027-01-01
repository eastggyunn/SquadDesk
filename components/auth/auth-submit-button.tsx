"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { primaryButton, secondaryButton } from "@/components/ui/button-styles";

export function AuthSubmitButton({
  label,
  pendingLabel,
  variant = "primary",
  disabled = false,
}: {
  label: string;
  pendingLabel: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      aria-label={pending ? pendingLabel : label}
      disabled={pending || disabled}
      aria-busy={pending}
      className={`w-full ${variant === "primary" ? primaryButton : secondaryButton}`}
    >
      {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      <span role="status">{pending ? pendingLabel : label}</span>
    </button>
  );
}
