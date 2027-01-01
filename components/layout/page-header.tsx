import type { ReactNode } from "react";

import { MobilePanelButton } from "./context-panel";

interface PageHeaderProps {
  panelLabel?: string;
  compact?: boolean;
  title: ReactNode;
  description?: ReactNode;
  /** 오른쪽에 붙는 주요 액션(대개 "+ 추가" 버튼). 모든 화면에서 같은 자리에 둔다. */
  action?: ReactNode;
}

/** 모든 앱 화면 공통 상단 — 제목/설명은 왼쪽, 주요 액션은 오른쪽. */
export function PageHeader({ title, description, action, panelLabel, compact }: PageHeaderProps) {
  return (
    // 휴대폰은 제목을 줄이고 간격을 좁힌다 — 상단 바 아래 첫 화면에 내용이 한 줄이라도 더 보이게.
    <div className="flex flex-wrap items-start justify-between gap-3 md:gap-4">
      <div className={compact ? "min-w-0 max-md:sr-only" : "min-w-0"}>
        <h1 className="text-[22px] font-medium leading-tight tracking-[-0.02em] text-zinc-50 md:text-[28px]">{title}</h1>
        {description && <p className="mt-1 text-[13px] text-zinc-500 md:text-sm">{description}</p>}
      </div>
      {(action || panelLabel) && <div className="flex max-w-full flex-wrap items-center gap-2">
        {panelLabel && <MobilePanelButton label={panelLabel} />}
        {action}
      </div>}
    </div>
  );
}
