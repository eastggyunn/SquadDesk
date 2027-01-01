import { Suspense } from "react";
import { DocsView } from "@/components/docs/docs-view";
import { ContextPanel, PanelSection } from "@/components/layout/context-panel";

export default function DocsPage() {
  // DocsView가 고른 문서(?doc=)를 useSearchParams로 읽는다.
  return (
    <Suspense fallback={
      <ContextPanel>
        <PanelSection title="문서">
          <p role="status" className="px-3 py-2 text-xs text-zinc-500">문서 목록을 불러오는 중…</p>
        </PanelSection>
      </ContextPanel>
    }>
      <DocsView />
    </Suspense>
  );
}
