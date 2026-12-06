"use client";

import { useEffect, useRef, type InputHTMLAttributes } from "react";
import { clamp, createSpring, startFrameLoop, stepSprings } from "@/lib/spring-sim";

/** 원본 tokens.css의 스프링(stiffness damping). */
const CARET_SPRING = [700, 32] as const;
const LABEL_SPRING = [420, 26] as const;
const SHAKE_SPRING = [700, 10] as const;
const SHAKE_KICK = 420;
const OUT_MS = 360;
/** 커서가 멈추고 이만큼 지나면 깜빡이기 시작한다. */
const CARET_IDLE_MS = 550;

interface SpringyInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "placeholder"> {
  id: string;
  label: string;
  /** 값이 바뀔 때마다(제출 실패 등) 글자들이 물결처럼 흔들리고 칸이 좌우로 떤다. */
  shakeKey?: number;
}

/**
 * 탄력 입력칸 — DesignBookmark "Springy input"을 옮겼다.
 * 진짜 <input>은 그대로 두고(입력·붙여넣기·선택·자동완성·접근성) 글자만 투명하게 한 뒤, 거울 층에 글자마다 span을 그린다.
 * 새 글자는 튀어 떨어지고 지운 글자는 날아가며, 커서는 스프링으로 따라가 빠를수록 길게 늘어난다.
 * 라벨은 칸 안에 있다가 포커스·입력이 생기면 위로 떠 작아진다.
 */
export function SpringyInput({ id, label, shakeKey = 0, ...inputProps }: SpringyInputProps) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLLabelElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const shakeRef = useRef(createSpring(0, ...SHAKE_SPRING));
  const spansRef = useRef<HTMLSpanElement[]>([]);

  useEffect(() => {
    const field = fieldRef.current!;
    const labelEl = labelRef.current!;
    const layer = layerRef.current!;
    const input = inputRef.current!;
    const caret = caretRef.current!;
    const caretX = createSpring(0, ...CARET_SPRING);
    const labelFloat = createSpring(0, ...LABEL_SPRING);
    const shake = shakeRef.current;
    let previous = "";
    let scroll = 0;
    let lastMove = 0;
    let isComposing = false;

    /** 이전 값과 비교해 바뀐 가운데만 고친다 — 지운 글자는 날아가고, 새 글자는 차례로 떨어진다. */
    function sync() {
      const next = input.value;
      if (next === previous) return;
      const spans = spansRef.current;
      let start = 0;
      while (start < previous.length && start < next.length && previous[start] === next[start]) start++;
      let end = 0;
      while (
        end < previous.length - start &&
        end < next.length - start &&
        previous[previous.length - 1 - end] === next[next.length - 1 - end]
      )
        end++;

      // 한글을 조합하는 동안(ㄱ→가→각)은 같은 자리 글자가 바뀌는 것이라 날리지 않고 바로 갈아 끼운다.
      for (const span of spans.splice(start, previous.length - start - end)) {
        if (isComposing) {
          span.remove();
          continue;
        }
        const left = span.offsetLeft;
        span.classList.remove("is-in", "is-nope");
        span.style.left = `${left}px`;
        span.classList.add("is-out");
        window.setTimeout(() => span.remove(), OUT_MS);
      }
      const inserted = Array.from(next.slice(start, next.length - end));
      const before = spans[start] ?? null;
      const fresh = inserted.map((ch, index) => {
        const span = document.createElement("span");
        span.className = isComposing && next.length <= previous.length ? "springy-ch" : "springy-ch is-in";
        span.textContent = ch;
        // 붙여넣기는 물결처럼 18ms씩 늦게 떨어진다.
        span.style.setProperty("--d", `${Math.min(index, 30) * 18}ms`);
        layer.insertBefore(span, before);
        return span;
      });
      spans.splice(start, 0, ...fresh);
      previous = next;
      lastMove = performance.now();
    }

    function caretTarget() {
      const spans = spansRef.current;
      if (!spans.length) return 0;
      const index = input.selectionEnd ?? spans.length;
      if (index < spans.length) return spans[index].offsetLeft;
      const last = spans[spans.length - 1];
      return last.offsetLeft + last.offsetWidth;
    }

    const markMove = () => (lastMove = performance.now());
    const onCompositionStart = () => (isComposing = true);
    const onCompositionEnd = () => {
      isComposing = false;
      sync();
    };
    input.addEventListener("input", sync);
    input.addEventListener("compositionstart", onCompositionStart);
    input.addEventListener("compositionend", onCompositionEnd);
    for (const type of ["keydown", "keyup", "click", "select"]) input.addEventListener(type, markMove);

    const stop = startFrameLoop((dt) => {
      // 자동완성은 input 이벤트 없이 값을 채우기도 해서 매 프레임 맞춰 본다(같으면 바로 끝난다).
      sync();
      const isFocused = document.activeElement === input;
      caretX.t = caretTarget();
      labelFloat.t = isFocused || input.value ? 1 : 0;
      stepSprings([caretX, labelFloat, shake], dt);

      // 글이 칸보다 길면 커서가 보이게 거울 층을 민다.
      const boxWidth = layer.parentElement!.clientWidth;
      const want = Math.max(0, caretX.t - boxWidth + 6);
      scroll += (want - scroll) * 0.25;
      if (Math.abs(want - scroll) < 0.3) scroll = want;
      layer.style.transform = `translateX(${-scroll}px)`;
      input.scrollLeft = scroll;

      // 커서는 빠르게 움직일수록 길어지고, 늘어난 쪽은 가는 방향의 뒤에 남는다.
      const speed = Math.abs(caretX.v);
      const stretch = Math.min(speed / 80, 7);
      caret.style.width = `${2 + stretch}px`;
      caret.style.transform = `translateX(${caretX.x - scroll - (caretX.v > 0 ? stretch : 0)}px)`;
      caret.style.opacity = isFocused ? "1" : "0";
      caret.classList.toggle("springy-caret-blink", isFocused && performance.now() - lastMove > CARET_IDLE_MS && speed < 5);

      const float = clamp(labelFloat.x, 0, 1.1);
      labelEl.style.transform = `translateY(${-13 * float}px) scale(${1 - 0.3 * float})`;
      field.style.transform = Math.abs(shake.x) > 0.05 ? `translateX(${shake.x}px)` : "";
    });

    return () => {
      stop();
      input.removeEventListener("input", sync);
      input.removeEventListener("compositionstart", onCompositionStart);
      input.removeEventListener("compositionend", onCompositionEnd);
      for (const type of ["keydown", "keyup", "click", "select"]) input.removeEventListener(type, markMove);
    };
  }, []);

  // 제출이 실패하면 글자들이 차례로 흔들리고(14ms 간격) 칸이 한 번 떤다.
  useEffect(() => {
    if (!shakeKey) return;
    spansRef.current.forEach((span, index) => {
      span.classList.remove("is-in", "is-nope");
      void span.offsetWidth; // 같은 애니메이션을 다시 시작하려면 한 번 그려야 한다.
      span.style.setProperty("--d", `${index * 14}ms`);
      span.classList.add("is-nope");
    });
    shakeRef.current.v += SHAKE_KICK;
  }, [shakeKey]);

  return (
    <div
      ref={fieldRef}
      className="relative h-14 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 transition-colors duration-200 focus-within:border-zinc-500"
    >
      <label
        ref={labelRef}
        htmlFor={id}
        className="pointer-events-none absolute left-4 top-[17px] origin-top-left whitespace-nowrap text-base text-zinc-500"
      >
        {label}
      </label>
      <div className="absolute left-4 right-4 top-[25px] h-6">
        <div className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre">
          <div ref={layerRef} className="absolute left-0 top-0 h-6 whitespace-pre text-base font-medium leading-6 text-zinc-100" />
        </div>
        <input
          ref={inputRef}
          id={id}
          spellCheck={false}
          {...inputProps}
          className="springy-field-input absolute inset-0 h-full w-full border-0 bg-transparent p-0 text-base font-medium leading-6 caret-transparent outline-none"
        />
        <span
          ref={caretRef}
          className="pointer-events-none absolute left-0 top-0.5 h-5 w-0.5 origin-left rounded-sm bg-zinc-100 opacity-0"
        />
      </div>
    </div>
  );
}
