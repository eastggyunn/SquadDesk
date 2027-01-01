"use client";

import { useEffect, useMemo, useState } from "react";
import type { ProjectDocument } from "@/lib/types";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useDocuments } from "@/lib/hooks/use-documents";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";
import { buildDocumentTree, type DocumentTemplate } from "@/lib/documents";
import { withObjectParticle } from "@/lib/format";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { PageHeader } from "@/components/layout/page-header";
import { ErrorAlert } from "@/components/ui/error-alert";
import { primaryButton } from "@/components/ui/button-styles";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { DocsPanel } from "./docs-panel";
import { discardDocumentDraft, DocumentEditor } from "./document-editor";
import { NewDocumentModal } from "./new-document-modal";
import { DocumentTasksSection } from "./document-tasks-section";

const DOCS_TITLE = "문서";
const DOCS_DESCRIPTION = "기획서·결정 기록·회의록을 프로젝트 안에 모아 두세요";

export function DocsView() {
  const supabaseMode = isSupabaseConfigured();
  const hasMounted = useHasMounted();
  const { id: userId } = useCurrentUser();
  const { activeProject } = useActiveProject();
  const projectId = supabaseMode ? (activeProject?.id ?? null) : null;
  const { documents, isLoading, error, loadDocument, addDocument, saveDocument, removeDocument } = useDocuments(projectId, userId);

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // 새 문서 모달: undefined = 닫힘, null = 최상위, 문자열 = 그 문서 아래.
  const [createParentId, setCreateParentId] = useState<string | null | undefined>(undefined);
  const [isCreating, setIsCreating] = useState(false);
  const [deleteVersion, setDeleteVersion] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [content, setContent] = useState<{ key: string; document?: ProjectDocument; error?: string }>();

  const tree = useMemo(() => buildDocumentTree(documents), [documents]);
  // 고른 문서는 주소(?doc=)에 둔다.
  const requestedId = searchParams.get("doc");
  const selected = documents.find((doc) => doc.id === requestedId) ?? null;
  const selectedId = selected?.id;
  const contentKey = `${userId ?? "demo"}:${projectId ?? "demo"}:${selectedId ?? ""}:${retry}`;
  const selectedContent = content?.key === contentKey ? content : undefined;
  const currentDocument = selectedContent?.document;
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    setContent(undefined);
    loadDocument(selectedId, controller.signal).then((document) => {
      if (!controller.signal.aborted) setContent({ key: contentKey, document });
    }).catch(() => {
      if (!controller.signal.aborted) setContent({ key: contentKey, error: "문서 본문을 불러오지 못했습니다." });
    });
    return () => controller.abort();
  }, [selectedId, contentKey, loadDocument]);
  const pendingDelete = documents.find((doc) => doc.id === pendingDeleteId) ?? null;
  const draftKey = (id: string) => `${userId ?? "demo"}:${projectId ?? "demo"}:${id}`;

  function select(documentId: string | null) {
    router.replace(documentId ? `${pathname}?doc=${documentId}` : pathname, { scroll: false });
  }

  async function handlePick(template: DocumentTemplate) {
    if (createParentId === undefined || isCreating) return;
    setIsCreating(true);
    const document = await addDocument({ parentId: createParentId, kind: template.kind, title: template.title, body: template.body });
    setIsCreating(false);
    setCreateParentId(undefined);
    if (!document) return;
    setCreatedId(document.id);
    select(document.id);
  }

  async function handleDeleteConfirmed() {
    if (!pendingDeleteId) return;
    const removed = await removeDocument(pendingDeleteId, deleteVersion);
    setPendingDeleteId(null);
    if (removed) {
      discardDocumentDraft(draftKey(pendingDeleteId));
      if (selected?.id === pendingDeleteId) select(null);
    }
  }

  // 활성 프로젝트는 localStorage에서 마운트 후에 정해진다 — 그 전에 "프로젝트 없음"이 번쩍이지 않게 기다린다.
  if (!hasMounted) return null;
  if (supabaseMode && !projectId) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={DOCS_TITLE} description={DOCS_DESCRIPTION} />
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-10 text-center text-sm text-zinc-500">
          소속된 프로젝트가 없습니다. 프로젝트에 참여한 뒤 다시 확인해주세요.
        </div>
      </div>
    );
  }

  const newDocumentButton = (
    <button type="button" onClick={() => setCreateParentId(null)} className={primaryButton}>
      <Plus className="h-4 w-4" />새 문서
    </button>
  );

  return (
    <div className="flex min-h-full flex-col gap-6">
      <ErrorAlert message={error} />

      {currentDocument ? (
        <div className="grid flex-1 gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
          <DocumentEditor
            key={draftKey(currentDocument.id)}
            document={currentDocument}
            draftKey={draftKey(currentDocument.id)}
            onSave={(input, expectedUpdatedAt, force) => saveDocument(currentDocument.id, input, expectedUpdatedAt, force)}
            onRequestDelete={version => { setDeleteVersion(version); setPendingDeleteId(currentDocument.id); }}
            startInEdit={currentDocument.id === createdId}
          />
          <DocumentTasksSection documentId={currentDocument.id} projectId={projectId} />
        </div>
      ) : (
        <>
          <PageHeader title={DOCS_TITLE} description={DOCS_DESCRIPTION} panelLabel="문서 목록" action={newDocumentButton} />
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-10 text-center text-sm text-zinc-500">
            {selectedContent?.error ? (
              <>
                <ErrorAlert message={selectedContent.error} />
                <button type="button" className="mt-3 text-cyan-400" onClick={() => setRetry((value) => value + 1)}>다시 시도</button>
              </>
            ) : isLoading || selected ? "문서를 불러오는 중입니다..." : documents.length > 0
              ? "문서 목록에서 열 문서를 선택하세요."
              : "아직 문서가 없습니다. 템플릿을 골라 첫 문서를 만들어 보세요."}
          </div>
        </>
      )}

      <DocsPanel tree={tree} selectedId={selected?.id ?? null} onSelect={select} onCreate={setCreateParentId} />

      <NewDocumentModal
        open={createParentId !== undefined}
        parentTitle={documents.find((doc) => doc.id === createParentId)?.title ?? null}
        isCreating={isCreating}
        onPick={handlePick}
        onClose={() => setCreateParentId(undefined)}
      />

      <DeleteConfirmModal
        open={pendingDelete !== null}
        description={pendingDelete ? `문서 ${withObjectParticle(`"${pendingDelete.title}"`)} 삭제하시겠습니까?` : undefined}
        helperText="하위 문서는 지워지지 않고 최상위 문서로 옮겨집니다."
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={handleDeleteConfirmed}
      />
    </div>
  );
}
