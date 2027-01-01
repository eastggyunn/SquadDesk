"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";

const BAR_COLORS = ["rgb(var(--red-400))", "rgb(var(--orange-400))", "rgb(var(--amber-400))", "rgb(var(--emerald-400))"];
const WORDS = ["너무 짧아요", "약함", "보통", "좋음", "강함"];

function rate(password: string) {
  if (password.length < 6) return 0;
  let score = 1;
  if (password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password) && password.length >= 10) score++;
  return score;
}

interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "placeholder" | "type"> {
  id: string;
  label: string;
  showStrength?: boolean;
}

export function PasswordField({ id, label, showStrength = false, ...inputProps }: PasswordFieldProps) {
  const [isShown, setIsShown] = useState(false);
  const [score, setScore] = useState(0);
  const Icon = isShown ? Eye : EyeOff;

  return (
    <div>
      <div className="relative flex h-14 items-center rounded-2xl border border-zinc-800 bg-zinc-950 pr-1.5 transition-colors focus-within:border-zinc-500">
        <input
          id={id}
          type={isShown ? "text" : "password"}
          spellCheck={false}
          {...inputProps}
          placeholder=" "
          onChange={(event) => {
            setScore(rate(event.target.value));
            inputProps.onChange?.(event);
          }}
          className="peer h-full min-w-0 flex-1 rounded-2xl bg-transparent pl-4 pt-4 text-base font-medium text-zinc-100 outline-none"
        />
        <label htmlFor={id} className="auth-field-label">{label}</label>
        <button
          type="button"
          onClick={() => setIsShown((value) => !value)}
          aria-pressed={isShown}
          aria-label={isShown ? "비밀번호 가리기" : "비밀번호 보기"}
          className="motion-icon-button flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition-[color,transform] hover:text-zinc-200"
        >
          <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
        </button>
      </div>
      {showStrength && (
        <>
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {BAR_COLORS.map((_, index) => (
              <i key={index} className="relative h-[5px] flex-1 overflow-hidden rounded-[3px] bg-zinc-800">
                <b
                  className="absolute inset-y-0 left-0 rounded-[3px]"
                  style={{
                    width: "100%",
                    transformOrigin: "left",
                    transform: score > index ? "scaleX(1)" : "scaleX(0)",
                    backgroundColor: BAR_COLORS[score - 1],
                    transition: "transform calc(.45s * var(--motion)) var(--spring)",
                    transitionDelay: `calc(${index * 45}ms * var(--motion))`,
                  }}
                />
              </i>
            ))}
          </div>
          <div className="mt-2.5 flex justify-between text-xs">
            <span id={`${id}-strength`} aria-live="polite" className="font-semibold text-zinc-500">{WORDS[score]}</span>
            <span className="text-zinc-600">6자 이상 · 숫자 · 기호</span>
          </div>
        </>
      )}
    </div>
  );
}
