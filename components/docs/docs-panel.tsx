"use client";

import { FilePlus2, FileText, Plus } from "lucide-react";
import { ContextPanel, PanelItem, PanelSection } from "@/components/layout/context-panel";
import { MAX_DOCUMENT_DEPTH, type DocumentTreeNode } from "@/lib/documents";

interface DocsPanelProps {
  tree: DocumentTreeNode[];
  selectedId: string | null;
  onSelect: (documentId: string) => void;
  /** parentId가 null이면 최상위 문서. */
  onCreate: (parentId: string | null) => void;
}

/** 문서 화면의 글래스 패널 — 문서 트리. 3단계보다 얕은 문서에는 마우스를 올리면 「하위 문서」 버튼이 보인다. */
export function DocsPanel({ tree, selectedId, onSelect, onCreate }: DocsPanelProps) {
  function renderNodes(nodes: DocumentTreeNode[]) {
    return nodes.map(({ document, depth, children }) => (
      <div key={document.id} className="flex flex-col gap-0.5">
        <div className="group relative w-full" style={{ paddingLeft: (depth - 1) * 14 }}>
          <PanelItem
            active={selectedId === document.id}
            onClick={() => onSelect(document.id)}
            icon={<FileText className="h-4 w-4 shrink-0 text-zinc-500" />}
          >
            {document.title}
          </PanelItem>
          {depth < MAX_DOCUMENT_DEPTH && (
            <button
              type="button"
              onClick={() => onCreate(document.id)}
              aria-label={`${document.title} 아래에 문서 추가`}
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md bg-surface-raised text-zinc-500 opacity-0 transition-[opacity,color] duration-150 hover:text-zinc-100 focus-visible:opacity-100 group-hover:opacity-100 touch:opacity-100"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {children.length > 0 && renderNodes(children)}
      </div>
    ));
  }

  return (
    <ContextPanel>
      <PanelSection
        title="문서"
        action={
          <button
            type="button"
            onClick={() => onCreate(null)}
            aria-label="새 문서"
            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 transition-[color,transform] duration-150 hover:text-zinc-100 motion-icon-press"
          >
            <Plus className="h-4 w-4" />
          </button>
        }
      >
        {tree.length > 0 ? renderNodes(tree) : <p className="px-3 py-2 text-xs text-zinc-600">아직 문서가 없습니다.</p>}
      </PanelSection>
    </ContextPanel>
  );
}
