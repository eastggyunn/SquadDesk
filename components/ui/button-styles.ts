// 버튼 스타일 단일 출처 — 화면마다 조금씩 달랐던 primary/secondary 버튼을 여기로 모은다.
const BASE =
  "motion-button inline-flex items-center justify-center gap-1.5 font-medium transition-[transform,background-color,color,opacity] disabled:cursor-not-allowed disabled:opacity-40";

/** 화면 상단 "+ 추가" 같은 주요 액션, 폼 제출. */
export const primaryButton = `${BASE} rounded-xl bg-cyan-500 px-4 py-2 text-sm text-zinc-950 hover:bg-cyan-400 disabled:hover:bg-cyan-500`;

/** 인라인 입력 옆 "추가", 작은 카드 안 액션. */
export const primaryButtonSm = `${BASE} rounded-lg bg-cyan-500 px-3 py-1.5 text-xs text-zinc-950 hover:bg-cyan-400 disabled:hover:bg-cyan-500`;

/** 취소 등 보조 액션. */
export const secondaryButton = `${BASE} rounded-xl border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100`;

/** 선택형 필터는 토글 묶음과 같은 높이와 표면을 쓴다. */
export const toolbarSelect =
  "h-10 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 text-xs font-medium text-zinc-100 hover:border-zinc-700 hover:bg-zinc-900 aria-expanded:border-cyan-500/60";

/** 검색 필드는 오른쪽을 고정하고 왼쪽 끝만 펼친다. */
export const searchSurface =
  "flex h-9 items-center overflow-hidden rounded-full bg-surface-hover text-sm text-zinc-400 transition-[width,background-color] duration-300 ease-[var(--ease-ui)]";

export const segmentedGroup = "relative flex w-fit items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 p-1";
export const segmentedItem =
  "motion-segment rounded-lg border px-3 py-1.5 text-xs font-medium transition-[transform,background-color,color,border-color]";

/** 툴바 안의 작은 보조 액션(예: "스프린트 관리"). */
export const secondaryButtonSm = `${BASE} rounded-xl border border-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100`;

/** 켜고 끄는 알약 칩(스프린트 고르기·직군 고르기). */
export function toggleChip(selected: boolean) {
  return `motion-facet rounded-full border px-3 py-1 text-xs font-medium transition-[transform,background-color,color,border-color] disabled:cursor-not-allowed ${
    selected
      ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-300"
      : "border-zinc-800 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300"
  }`;
}
