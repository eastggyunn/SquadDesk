"use client";

import { memo } from "react";
import { COUNT_CSS_TRANSITION } from "@/lib/motion";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * 값이 바뀌면 자릿수가 주행 거리계처럼 굴러 새 숫자에 멈춘다. CSS transition이라 처음 그릴 때는 굴리지 않는다.
 * 건수·진행률처럼 바뀐 사실 자체가 정보인 숫자에만 쓴다. 화면 읽기 프로그램에는 값만 읽힌다.
 */
export const AnimatedNumber = memo(function AnimatedNumber({ value, className = "" }: { value: number; className?: string }) {
  const chars = Array.from(String(value));
  return (
    <span className={`inline-flex tabular-nums ${className}`}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="inline-flex">
        {/* 자리 단위(일·십·백…)로 key를 줘서 자릿수가 늘거나 줄어도 같은 자리끼리 이어 굴린다. */}
        {chars.map((char, index) => {
          const place = chars.length - index;
          return /\d/.test(char) ? <Digit key={place} digit={Number(char)} /> : <span key={`${char}${place}`}>{char}</span>;
        })}
      </span>
    </span>
  );
});

function Digit({ digit }: { digit: number }) {
  return (
    <span className="relative inline-block overflow-hidden">
      {/* 칸 크기를 잡는 보이지 않는 글자 — tabular-nums라 모든 숫자 폭이 같다. */}
      <span className="invisible">0</span>
      <span
        className="absolute inset-x-0 top-0 flex flex-col"
        style={{ transform: `translateY(${-digit * 10}%)`, transition: COUNT_CSS_TRANSITION }}
      >
        {DIGITS.map((value) => (
          <span key={value}>{value}</span>
        ))}
      </span>
    </span>
  );
}
