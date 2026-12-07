import { Suspense } from "react";
import { DocsView } from "@/components/docs/docs-view";

export default function DocsPage() {
  // DocsView가 고른 문서(?doc=)를 useSearchParams로 읽는다.
  return (
    <Suspense>
      <DocsView />
    </Suspense>
  );
}
