"use client";

import { isImeComposing } from "@/lib/ime";
import { useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Download, Eye, History, Pencil, Plus, RefreshCw, Trash2, UploadCloud, X } from "lucide-react";
import {
  useSyncedAssetsStore,
  type SyncedAsset,
  type SyncedAssetCategory,
} from "@/lib/store/synced-assets-store";
import { HydrationGate } from "@/components/ui/hydration-gate";
import { AttachmentIcon, inferAttachmentKind, isImageAttachment } from "@/components/kanban/attachment-icon";
import { downloadMockAttachment } from "@/lib/mock-download";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useSupabaseSyncedAssets } from "@/lib/supabase/hooks/use-supabase-synced-assets";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { createAttachmentPreviewUrl, downloadAttachment } from "@/lib/supabase/repositories/attachments";
import type { AssetSyncHistoryEntry } from "@/lib/supabase/repositories/synced-assets";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { ErrorAlert } from "@/components/ui/error-alert";
import { FileDropZone, type DropZoneBatch } from "@/components/ui/file-drop-zone";
import { useUploadProgress } from "@/lib/upload-progress";
import { AttachmentPreviewModal } from "@/components/ui/attachment-preview-modal";
import { AssetVersionHistoryModal } from "./asset-version-history-modal";
import { AssetVersionCompareModal } from "./asset-version-compare-modal";
import { primaryButtonSm } from "@/components/ui/button-styles";
import { SPRING } from "@/lib/motion";

const DASHBOARD_UPLOAD_SOURCE = "대시보드에서 직접 업로드";
/** 대시보드에서 기본으로 보여줄 카테고리 수 — 하단 위젯이라 화면을 많이 차지하지 않게 최신 항목만 먼저 보여준다. */
const VISIBLE_CATEGORY_LIMIT = 4;

export function SyncedAssetsWidget() {
  const supabaseMode = isSupabaseConfigured();
  const currentUser = useCurrentUser();
  const { activeProject } = useActiveProject();
  const activeProjectId = supabaseMode ? (activeProject?.id ?? null) : null;

  // 두 데이터 소스 모두 항상 호출한다(Hooks 규칙) — 실제로 화면에 쓰이는 쪽만 아래에서 고른다.
  const mockCategories = useSyncedAssetsStore((state) => state.categories);
  const mockAssets = useSyncedAssetsStore((state) => state.assets);
  const mockAddCategory = useSyncedAssetsStore((state) => state.addCategory);
  const mockRemoveCategory = useSyncedAssetsStore((state) => state.removeCategory);
  const mockSyncAsset = useSyncedAssetsStore((state) => state.syncAsset);
  const mockRenameAsset = useSyncedAssetsStore((state) => state.renameAsset);

  const supabaseAssets = useSupabaseSyncedAssets(activeProjectId, currentUser.id);

  const categories = supabaseMode ? supabaseAssets.categories : mockCategories;
  const assets = supabaseMode ? supabaseAssets.assets : mockAssets;

  const [isAdding, setIsAdding] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const addButtonRef = useRef<HTMLButtonElement>(null);
  /** 카테고리별 마지막 업로드 — 카드의 드롭존이 진행률·완료·실패를 그 자리에서 보여 준다. */
  const [uploads, setUploads] = useState<Record<string, CardUpload>>({});
  const [pendingDeleteCategoryId, setPendingDeleteCategoryId] = useState<string | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(false);

  const isAddingCategory = supabaseMode && supabaseAssets.isAddingCategory;

  function handleCreateCategory() {
    if (isAddingCategory) return; // 저장 중 재실행 방지 — 실제 중복 방지는 훅의 in-flight guard가 보장한다
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;

    if (supabaseMode) supabaseAssets.addCategory(trimmed);
    else mockAddCategory(trimmed);
    setNewCategoryName("");
    setIsAdding(false);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isImeComposing(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      handleCreateCategory();
    }
  }

  function handleUpload(categoryId: string, file: File) {
    if (uploads[categoryId]?.status === "uploading") return;
    // 첨부 id를 여기서 만들어 카드가 이 업로드의 진행률을 구독할 수 있게 한다.
    const attachmentId = crypto.randomUUID();
    const base = { key: Date.now(), attachmentId, file };
    const settle = (error: string | null) =>
      setUploads((prev) =>
        prev[categoryId]?.attachmentId === attachmentId
          ? { ...prev, [categoryId]: { ...base, status: error ? "error" : "done", error: error ?? undefined } }
          : prev
      );
    if (supabaseMode) {
      setUploads((prev) => ({ ...prev, [categoryId]: { ...base, status: "uploading" } }));
      supabaseAssets.uploadAsset(categoryId, file, DASHBOARD_UPLOAD_SOURCE, attachmentId).then(settle);
      return;
    }
    setUploads((prev) => ({ ...prev, [categoryId]: { ...base, status: "done" } }));
    mockSyncAsset(
      categoryId,
      { id: crypto.randomUUID(), name: file.name, kind: inferAttachmentKind(file.name) },
      DASHBOARD_UPLOAD_SOURCE
    );
  }

  function handleRename(categoryId: string, name: string) {
    if (supabaseMode) supabaseAssets.renameAsset(categoryId, name);
    else mockRenameAsset(categoryId, name);
  }

  function confirmRemoveCategory() {
    if (!pendingDeleteCategoryId) return;
    if (supabaseMode) supabaseAssets.removeCategory(pendingDeleteCategoryId);
    else mockRemoveCategory(pendingDeleteCategoryId);
    setPendingDeleteCategoryId(null);
  }

  const pendingDeleteCategory = categories.find((category) => category.id === pendingDeleteCategoryId);

  // 최근에 갱신된 카테고리부터 보여준다 — 아직 아무것도 동기화되지 않은 카테고리는 뒤로 밀린다.
  const sortedCategories = [...categories].sort((a, b) => {
    const aUpdatedAt = assets[a.id]?.updatedAt ?? "";
    const bUpdatedAt = assets[b.id]?.updatedAt ?? "";
    return bUpdatedAt.localeCompare(aUpdatedAt);
  });
  const hasHiddenCategories = sortedCategories.length > VISIBLE_CATEGORY_LIMIT;
  const visibleCategories = showAllCategories ? sortedCategories : sortedCategories.slice(0, VISIBLE_CATEGORY_LIMIT);

  return (
    <HydrationGate>
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-4 md:p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-medium text-zinc-200">최신 통합 에셋</h2>
        </div>
        <div className="flex items-center gap-3">
          {hasHiddenCategories && (
            <button
              type="button"
              onClick={() => setShowAllCategories((prev) => !prev)}
              className="text-xs text-zinc-500 transition-colors hover:text-zinc-300"
            >
              {showAllCategories ? "간략히 보기" : `전체 보기 (${categories.length})`}
            </button>
          )}
          <button
            ref={addButtonRef}
            type="button"
            onClick={() => setIsAdding((prev) => !prev)}
            aria-expanded={isAdding}
            className="flex items-center gap-1 text-xs font-medium text-cyan-400 transition-[color,transform] duration-150 hover:text-cyan-300 motion-control-press"
          >
            <Plus className="h-3.5 w-3.5" />
            카테고리 추가
          </button>
        </div>
      </div>

      {supabaseMode && supabaseAssets.error && (
        <div className="mt-3">
          <ErrorAlert message={supabaseAssets.error} />
        </div>
      )}

      {/* 카테고리 이름은 짧아서 버튼 바로 아래 작은 팝업으로 받는다(Enter로 추가, Esc·바깥 클릭으로 닫기). */}
      <AnchoredPopover
        open={isAdding}
        onClose={() => setIsAdding(false)}
        anchorRef={addButtonRef}
        placement="bottom"
        align="end"
        widthClassName="w-64"
      >
        <p className="px-0.5 pb-2 text-[11px] font-medium text-zinc-500">새 카테고리</p>
        <div className="flex items-center gap-1.5">
          <input
            autoFocus
            value={newCategoryName}
            disabled={isAddingCategory}
            maxLength={24}
            onChange={(event) => setNewCategoryName(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="예: 사운드, 기획 문서"
            aria-label="새 카테고리 이름"
            className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 transition-opacity duration-150 focus:border-cyan-500 focus:outline-none disabled:opacity-60"
          />
          <button
            type="button"
            onClick={handleCreateCategory}
            disabled={isAddingCategory || !newCategoryName.trim()}
            className={`shrink-0 ${primaryButtonSm}`}
          >
            {isAddingCategory ? "저장 중..." : "추가"}
          </button>
        </div>
      </AnchoredPopover>

      {supabaseMode && supabaseAssets.isLoading ? (
        <p className="mt-4 py-6 text-center text-xs text-zinc-600">불러오는 중입니다...</p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <AnimatePresence initial={false}>
            {visibleCategories.map((category) => (
              <SyncedAssetCard
                key={category.id}
                category={category}
                asset={assets[category.id]}
                isSupabaseMode={supabaseMode}
                upload={uploads[category.id]}
                onUpload={handleUpload}
                onRestored={supabaseAssets.refetchAssetFor}
                onRename={handleRename}
                onRemoveCategory={() => setPendingDeleteCategoryId(category.id)}
              />
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>

    <DeleteConfirmModal
      open={pendingDeleteCategoryId !== null}
      description={
        pendingDeleteCategory ? `"${pendingDeleteCategory.label}" 카테고리를 삭제하시겠습니까?` : undefined
      }
      helperText={
        supabaseMode
          ? "이 카테고리에 직접 업로드한 파일은 함께 삭제되고, 작업·버그·채팅에서 동기화된 원본 첨부는 그대로 남습니다."
          : undefined
      }
      onCancel={() => setPendingDeleteCategoryId(null)}
      onConfirm={confirmRemoveCategory}
    />
    </HydrationGate>
  );
}

interface CardUpload {
  key: number;
  attachmentId: string;
  file: File;
  status: "uploading" | "done" | "error";
  error?: string;
}

interface SyncedAssetCardProps {
  category: SyncedAssetCategory;
  asset: SyncedAsset | undefined;
  isSupabaseMode: boolean;
  /** 이 카드의 마지막 업로드(없으면 undefined). */
  upload: CardUpload | undefined;
  onRestored: (categoryId: string) => Promise<void>;
  onUpload: (categoryId: string, file: File) => void;
  onRename: (categoryId: string, name: string) => void;
  onRemoveCategory: () => void;
}

function SyncedAssetCard({
  category,
  asset,
  isSupabaseMode,
  upload,
  onUpload,
  onRestored,
  onRename,
  onRemoveCategory,
}: SyncedAssetCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const percent = useUploadProgress(upload?.attachmentId ?? "");
  const batch: DropZoneBatch | null = upload
    ? {
        key: upload.key,
        isRealUpload: isSupabaseMode,
        items: [
          {
            id: upload.attachmentId,
            name: upload.file.name,
            status: upload.status,
            percent: upload.status === "uploading" ? percent ?? 0 : 100,
            error: upload.error,
            retryable: true,
          },
        ],
      }
    : null;
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isPreviewingCurrent, setIsPreviewingCurrent] = useState(false);
  /** 이 카드가 지금 무엇을 열고 있는지 — 버전 이력과 비교는 동시에 열리지 않는다(비교는 이력에서 골라 들어간다). */
  const [dialog, setDialog] = useState<
    { type: "none" } | { type: "history" } | { type: "compare"; entries: [AssetSyncHistoryEntry, AssetSyncHistoryEntry] }
  >({ type: "none" });

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onUpload(category.id, file);
  }


  function startRename() {
    if (!asset) return;
    setRenameValue(asset.attachment.name);
    setIsRenaming(true);
  }

  function commitRename() {
    const trimmed = renameValue.trim();
    if (trimmed) onRename(category.id, trimmed);
    setIsRenaming(false);
  }

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isImeComposing(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      commitRename();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsRenaming(false);
    }
  }

  async function handleDownload() {
    if (!asset) return;
    if (isSupabaseMode && asset.attachment.storagePath) {
      setDownloadError(null);
      try {
        await downloadAttachment(getBrowserSupabaseClient(), {
          storagePath: asset.attachment.storagePath,
          name: asset.attachment.name,
        });
      } catch (err) {
        setDownloadError(err instanceof Error ? err.message : "다운로드에 실패했습니다.");
      }
      return;
    }
    downloadMockAttachment(asset.attachment.name);
  }

  const canDownload = !isSupabaseMode || Boolean(asset?.attachment.storagePath);

  return (
    <>
    <motion.li
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={SPRING.collapse}
      className="relative"
    >
      <input ref={fileInputRef} type="file" onChange={handleFileInputChange} className="hidden" />
      {/* 카드 전체가 드롭존이다 — 끌어 오면 파일 칩이 따라오고, 놓으면 실제 업로드 진행률·완료·실패를 그 자리에서 보여 준다.
          비어 있으면 눌러서 파일을 고르고, 채워져 있으면 평소엔 에셋 정보를 보여 준다. */}
      <FileDropZone
        variant="compact"
        className="pr-9"
        label={category.label}
        hint="클릭하거나 끌어 놓아 업로드"
        onFiles={(files) => onUpload(category.id, files[0])}
        onClick={asset ? undefined : () => fileInputRef.current?.click()}
        batch={batch}
        onRetry={upload ? () => onUpload(category.id, upload.file) : undefined}
      >
        {asset ? (
          <div className="flex w-full items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-zinc-500">{category.label}</p>
                  <motion.div
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={SPRING.collapse}
                  >
                    {isRenaming ? (
                      <div className="mt-1 flex items-center gap-1">
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(event) => setRenameValue(event.target.value)}
                          onKeyDown={handleRenameKeyDown}
                          onBlur={commitRename}
                          className="min-w-0 flex-1 rounded border border-cyan-600 bg-zinc-950 px-1.5 py-0.5 text-sm text-zinc-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={commitRename}
                          title="이름 저장"
                          className="shrink-0 rounded p-1 text-zinc-500 transition-transform duration-150 hover:text-cyan-400 motion-icon-press"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => setIsRenaming(false)}
                          title="취소"
                          className="shrink-0 rounded p-1 text-zinc-500 transition-transform duration-150 hover:text-red-400 motion-icon-press"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1 flex items-center gap-1.5">
                        <AttachmentIcon kind={asset.attachment.kind} className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                        {asset.attachment.url ? (
                          <a
                            href={asset.attachment.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate text-sm text-zinc-100 underline-offset-2 hover:text-cyan-400 hover:underline"
                          >
                            {asset.attachment.name}
                          </a>
                        ) : (
                          <span className="truncate text-sm text-zinc-100">{asset.attachment.name}</span>
                        )}
                        <button
                          type="button"
                          onClick={startRename}
                          title="이름 수정"
                          className="shrink-0 rounded p-0.5 text-zinc-600 transition-transform duration-150 hover:text-cyan-400 motion-icon-press"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    <p className="mt-0.5 truncate text-[11px] text-zinc-600">
                      {asset.sourceLabel} · {asset.updatedAt}
                    </p>
                    {downloadError && <p className="mt-0.5 text-[11px] text-red-400">{downloadError}</p>}
                  </motion.div>
            </div>
            {!isRenaming && (
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="파일 교체 업로드"
                  className="rounded-md p-1.5 text-zinc-500 transition-transform duration-150 hover:bg-zinc-800 hover:text-cyan-400 motion-icon-press"
                >
                  <UploadCloud className="h-4 w-4" />
                </button>
                {isSupabaseMode && isImageAttachment(asset.attachment) && asset.attachment.storagePath && (
                  <button
                    type="button"
                    onClick={() => setIsPreviewingCurrent(true)}
                    title="미리보기"
                    className="rounded-md p-1.5 text-zinc-500 transition-transform duration-150 hover:bg-zinc-800 hover:text-cyan-400 motion-icon-press"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                )}
                {canDownload && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    title="다운로드"
                    className="rounded-md p-1.5 text-zinc-500 transition-transform duration-150 hover:bg-zinc-800 hover:text-cyan-400 motion-icon-press"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                )}
                {isSupabaseMode && (
                  <button
                    type="button"
                    onClick={() => setDialog({ type: "history" })}
                    title="버전 이력"
                    className="rounded-md p-1.5 text-zinc-500 transition-transform duration-150 hover:bg-zinc-800 hover:text-cyan-400 motion-icon-press"
                  >
                    <History className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        ) : undefined}
      </FileDropZone>

      <button
        type="button"
        onClick={onRemoveCategory}
        title="카테고리 삭제"
        className="absolute right-2 top-2 rounded p-1 text-zinc-600 transition-transform duration-150 hover:text-red-400 motion-icon-press"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </motion.li>

    {isSupabaseMode && asset && (
      <AttachmentPreviewModal
        open={isPreviewingCurrent}
        fileName={asset.attachment.name}
        resolveUrl={
          asset.attachment.storagePath
            ? async () => createAttachmentPreviewUrl(getBrowserSupabaseClient(), asset.attachment.storagePath!)
            : null
        }
        onClose={() => setIsPreviewingCurrent(false)}
      />
    )}

    {isSupabaseMode && (
      <>
        <AssetVersionHistoryModal
          onRestored={onRestored}
          open={dialog.type === "history"}
          categoryId={category.id}
          categoryLabel={category.label}
          onClose={() => setDialog({ type: "none" })}
          onCompare={(entries) => setDialog({ type: "compare", entries })}
        />
        <AssetVersionCompareModal
          open={dialog.type === "compare"}
          entries={dialog.type === "compare" ? dialog.entries : null}
          onBack={() => setDialog({ type: "history" })}
          onClose={() => setDialog({ type: "none" })}
        />
      </>
    )}
    </>
  );
}
