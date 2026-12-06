"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { clamp, createSpring, startFrameLoop, stepSprings, type SpringState } from "@/lib/spring-sim";

/** 원본 tokens.css·pass.js의 스프링(stiffness damping). */
const BAR_SPRING = [260, 24] as const;
const EYE_SPRING = [300, 24] as const;
const WORD_SPRING = [300, 24] as const;
const LABEL_SPRING = [420, 26] as const;
const SHAKE_SPRING = [700, 10] as const;
const SHAKE_KICK = 420;
/** 막대가 하나씩 차는 시차(초). */
const BAR_STAGGER = 0.06;
const SLASH_LENGTH = 22;

/** 약함 → 강함 순서의 막대 색(빨강·주황·노랑·초록). */
const BAR_COLORS = ["rgb(var(--red-400))", "rgb(var(--orange-400))", "rgb(var(--amber-400))", "rgb(var(--emerald-400))"];
const WORDS = ["너무 짧아요", "약함", "보통", "좋음", "강함"];
/** 가입 최소 길이(Supabase 설정)와 맞춘다. */
const MIN_LENGTH = 6;

/** 0~4점: 6자 미만이면 0, 그다음 대소문자 섞기(8자+)·숫자·기호(10자+)마다 1점. */
function rate(password: string) {
  if (password.length < MIN_LENGTH) return 0;
  let score = 1;
  if (password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password) && password.length >= 10) score++;
  return score;
}

interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "placeholder" | "type"> {
  id: string;
  label: string;
  /** 가입처럼 새 비밀번호를 만들 때 강도 막대를 보여 준다. 로그인에서는 끈다. */
  showStrength?: boolean;
  shakeKey?: number;
}

/**
 * 비밀번호 칸 — DesignBookmark "Password strength"를 옮겼다.
 * 네 막대가 하나씩(0.06초 간격) 차오르며 빨강→초록으로 바뀌고, 아래 강도 글자가 살짝 떠오르며 바뀐다.
 * 눈 버튼은 가릴 때 사선이 그어지고 눈동자가 작아진다. 라벨은 탄력 입력칸(SpringyInput)과 같이 위로 뜬다.
 */
export function PasswordField({ id, label, showStrength = false, shakeKey = 0, ...inputProps }: PasswordFieldProps) {
  const [isShown, setIsShown] = useState(false);
  const [score, setScore] = useState(0);
  const [hasValue, setHasValue] = useState(false);

  const fieldRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLLabelElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const slashRef = useRef<SVGPathElement>(null);
  const pupilRef = useRef<SVGCircleElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const barRefs = useRef<(HTMLElement | null)[]>([]);

  const springs = useRef({
    bars: [0, 1, 2, 3].map(() => createSpring(0, ...BAR_SPRING)),
    eye: createSpring(0, ...EYE_SPRING),
    word: createSpring(1, ...WORD_SPRING),
    label: createSpring(0, ...LABEL_SPRING),
    shake: createSpring(0, ...SHAKE_SPRING),
  });
  const scoreRef = useRef(score);
  scoreRef.current = score;

  useEffect(() => {
    const { bars, eye, word, label: labelFloat, shake } = springs.current;
    const all: SpringState[] = [...bars, eye, word, labelFloat, shake];
    return startFrameLoop((dt) => {
      const input = inputRef.current;
      if (!input) return;
      labelFloat.t = document.activeElement === input || input.value ? 1 : 0;
      stepSprings(all, dt);

      const color = BAR_COLORS[clamp(scoreRef.current - 1, 0, 3)];
      bars.forEach((bar, index) => {
        const el = barRefs.current[index];
        if (!el) return;
        el.style.width = `${clamp(bar.x, 0, 1.05) * 100}%`;
        el.style.background = color;
      });
      if (wordRef.current) {
        const rise = clamp(word.x, 0, 1);
        wordRef.current.style.color = scoreRef.current > 0 && input.value ? color : "";
        wordRef.current.style.opacity = `${rise}`;
        wordRef.current.style.transform = `translateY(${(1 - rise) * 6}px)`;
      }
      const open = clamp(eye.x, 0, 1);
      slashRef.current?.style.setProperty("stroke-dashoffset", `${SLASH_LENGTH * open}`);
      pupilRef.current?.style.setProperty("transform", `scale(${0.5 + 0.5 * open})`);

      const float = clamp(labelFloat.x, 0, 1.1);
      if (labelRef.current) labelRef.current.style.transform = `translateY(${-13 * float}px) scale(${1 - 0.3 * float})`;
      if (fieldRef.current) fieldRef.current.style.transform = Math.abs(shake.x) > 0.05 ? `translateX(${shake.x}px)` : "";
    });
  }, []);

  // 점수가 바뀌면 막대를 앞에서부터 하나씩 채우거나 비우고, 강도 글자를 아래에서 다시 띄운다.
  useEffect(() => {
    const { bars, word } = springs.current;
    const timers = bars.map((bar, index) =>
      window.setTimeout(() => (bar.t = index < score ? 1 : 0), index * BAR_STAGGER * 1000)
    );
    word.x = 0;
    word.t = 1;
    return () => timers.forEach(window.clearTimeout);
  }, [score]);

  useEffect(() => {
    springs.current.eye.t = isShown ? 1 : 0;
  }, [isShown]);

  useEffect(() => {
    if (shakeKey) springs.current.shake.v += SHAKE_KICK;
  }, [shakeKey]);

  return (
    <div>
      <div
        ref={fieldRef}
        className="relative flex h-14 items-center rounded-2xl border border-zinc-800 bg-zinc-950 pl-4 pr-1.5 transition-colors duration-200 focus-within:border-zinc-500"
      >
        <label
          ref={labelRef}
          htmlFor={id}
          className="pointer-events-none absolute left-4 top-[17px] origin-top-left whitespace-nowrap text-base text-zinc-500"
        >
          {label}
        </label>
        <input
          ref={inputRef}
          id={id}
          type={isShown ? "text" : "password"}
          spellCheck={false}
          {...inputProps}
          onChange={(event) => {
            setScore(rate(event.target.value));
            setHasValue(event.target.value.length > 0);
            inputProps.onChange?.(event);
          }}
          className="mt-[18px] h-6 min-w-0 flex-1 border-0 bg-transparent p-0 text-base font-medium tracking-[0.04em] text-zinc-100 outline-none"
        />
        <button
          type="button"
          onClick={() => setIsShown((value) => !value)}
          aria-pressed={isShown}
          aria-label={isShown ? "비밀번호 가리기" : "비밀번호 보기"}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition-[color,transform] duration-150 hover:text-zinc-200 active:scale-95"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-[22px] w-[22px]"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
            <circle ref={pupilRef} cx="12" cy="12" r="2.8" style={{ transformOrigin: "12px 12px", transform: "scale(0.5)" }} />
            {/* 가린 상태에서는 사선이 그어져 있고, 보이면 사선이 거둬진다. */}
            <path ref={slashRef} d="M4.5 4.5l15 15" style={{ strokeDasharray: SLASH_LENGTH, strokeDashoffset: 0 }} />
          </svg>
        </button>
      </div>

      {showStrength && (
        <>
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => (
              <i key={index} className="relative h-[5px] flex-1 overflow-hidden rounded-[3px] bg-zinc-800">
                <b ref={(node) => void (barRefs.current[index] = node)} className="absolute inset-y-0 left-0 w-0 rounded-[3px]" />
              </i>
            ))}
          </div>
          <div className="mt-2.5 flex justify-between text-xs">
            <span ref={wordRef} id={`${id}-strength`} aria-live="polite" className="font-semibold text-zinc-500">
              {hasValue ? WORDS[score] : WORDS[0]}
            </span>
            <span className="text-zinc-600">6자 이상 · 숫자 · 기호</span>
          </div>
        </>
      )}
    </div>
  );
}
