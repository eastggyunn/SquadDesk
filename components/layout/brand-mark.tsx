/**
 * SquadDesk 마크 — 책상(둥근 막대) 하나에 둘러앉은 팀원 셋. 가운데 사람이 살짝 높아
 * 한 덩어리의 "스쿼드"로 읽힌다. currentColor로 그려 레일·파비콘 어디서든 바탕에 맞춘다.
 * 같은 도형이 app/icon.svg(파비콘)에도 있다 — 바꿀 때 함께 바꾼다.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <circle cx="5.5" cy="8" r="2.5" />
      <circle cx="12" cy="6" r="2.75" />
      <circle cx="18.5" cy="8" r="2.5" />
      <rect x="2" y="12.5" width="20" height="5" rx="2.5" />
      <rect x="5" y="19" width="14" height="2" rx="1" opacity="0.45" />
    </svg>
  );
}
