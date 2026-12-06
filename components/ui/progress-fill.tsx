import { PROGRESS_CSS_TRANSITION } from "@/lib/motion";

/** 이보다 낮은 진행률에서도 그라데이션이 이만큼(앞쪽 %)은 막대 안에 담겨 보인다 — 짧은 막대가 한 색으로 보이지 않게. */
const MIN_SPECTRUM = 30;

/**
 * 진행률 막대의 채움 — 트랙 전체 너비의 그라데이션(--progress-gradient: 분홍 → 산호 → 살구 → 민트 → 하늘색)을
 * 왼쪽부터 드러낸다. 낮을 땐 분홍·산호빛만, 차오를수록 민트·하늘색까지 보여 한눈에 상태가 읽힌다.
 * 바깥은 왼쪽으로 밀고 안쪽은 같은 만큼 되돌려 그라데이션이 트랙에 고정된다 — 둘 다 transform이라
 * 레이아웃·페인트 없이 움직인다. 트랙(높이·배경·overflow-hidden)은 부모가 정한다.
 */
export function ProgressFill({ percent }: { percent: number }) {
  const shown = Math.min(100, Math.max(0, percent));
  const hidden = 100 - shown;
  return (
    <span
      className="block h-full overflow-hidden rounded-full"
      style={{ transform: `translateX(-${hidden}%)`, transition: PROGRESS_CSS_TRANSITION }}
    >
      <span
        className="block h-full"
        style={{
          backgroundImage: "var(--progress-gradient)",
          backgroundSize: `${(shown / Math.max(shown, MIN_SPECTRUM)) * 100}% 100%`,
          backgroundRepeat: "no-repeat",
          transform: `translateX(${hidden}%)`,
          transition: PROGRESS_CSS_TRANSITION,
        }}
      />
    </span>
  );
}
