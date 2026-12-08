import type { InputHTMLAttributes } from "react";

interface AuthInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "placeholder"> {
  id: string;
  label: string;
}

export function AuthInput({ id, label, ...inputProps }: AuthInputProps) {
  return (
    <div className="relative h-14 rounded-2xl border border-zinc-800 bg-zinc-950 transition-colors focus-within:border-zinc-500">
      <input
        id={id}
        spellCheck={false}
        {...inputProps}
        placeholder=" "
        className="peer h-full w-full rounded-2xl bg-transparent px-4 pt-4 text-base font-medium text-zinc-100 outline-none"
      />
      <label htmlFor={id} className="auth-field-label">{label}</label>
    </div>
  );
}
