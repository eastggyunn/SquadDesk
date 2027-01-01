import type { CSSProperties } from "react";

export function ProgressFill({ percent }: { percent: number }) {
  const shown = Math.min(100, Math.max(0, percent));
  return (
    <span
      className="motion-progress block h-full rounded-full"
      style={{
        "--progress": shown / 100,
        backgroundImage: "var(--progress-gradient)",
        backgroundSize: `${Math.max(100, 3000 / (shown || 1))}% 100%`,
      } as CSSProperties}
    />
  );
}
