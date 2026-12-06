/**
 * 아주 작은 스프링 시뮬레이션 — DesignBookmark 모션 컴포넌트(motion.js)의 계산을 그대로 옮겼다.
 * 매 프레임 값을 직접 그려야 하는 곳(글자 커서처럼 속도에 따라 모양이 바뀌는 것)에만 쓴다.
 * 나머지 모션은 lib/motion.ts의 framer-motion 프리셋을 쓴다.
 */
export interface SpringState {
  /** 현재 값 */
  x: number;
  /** 속도(단위/초) */
  v: number;
  /** 목표 값 */
  t: number;
  /** stiffness */
  k: number;
  /** damping */
  c: number;
}

export const createSpring = (x: number, stiffness: number, damping: number): SpringState => ({
  x,
  v: 0,
  t: x,
  k: stiffness,
  c: damping,
});

/** 원본처럼 한 프레임을 4번에 나눠 적분한다(뻣뻣한 스프링도 튀지 않게). */
export function stepSprings(springs: SpringState[], frameSeconds: number) {
  const dt = Math.min(frameSeconds, 1 / 30) / 4;
  for (let sub = 0; sub < 4; sub++) {
    for (const s of springs) {
      const a = -s.k * (s.x - s.t) - s.c * s.v;
      s.v += a * dt;
      s.x += s.v * dt;
    }
  }
}

/** 마운트된 동안 매 프레임 onFrame(초)을 부른다. 반환값으로 멈춘다. */
export function startFrameLoop(onFrame: (dt: number) => void) {
  let last = performance.now();
  let id = requestAnimationFrame(function tick(now) {
    onFrame((now - last) / 1000);
    last = now;
    id = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(id);
}

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
