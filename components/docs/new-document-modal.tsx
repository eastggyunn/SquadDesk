"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ClipboardCheck, FileText, Gavel, NotebookPen, RefreshCcw, type LucideIcon } from "lucide-react";
import type { DocumentKind } from "@/lib/types";
import { DOCUMENT_TEMPLATES, type DocumentTemplate } from "@/lib/documents";
import { ModalPortal } from "@/components/ui/modal-portal";
import { secondaryButton } from "@/components/ui/button-styles";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { FADE, MODAL_MOTION } from "@/lib/motion";
import { useOverlayDepth } from "@/lib/store/overlay-store";

const TEMPLATE_ICONS: Record<DocumentKind, LucideIcon> = {
  page: FileText,
  decision: Gavel,
  playtest: ClipboardCheck,
  retro: RefreshCcw,
  meeting: NotebookPen,
};

interface NewDocumentModalProps {
  open: boolean;
  /** 하위 문서로 만들 때 상위 문서 제목 — 안내 문구에만 쓴다. */
  parentTitle: string | null;
  isCreating: boolean;
  onPick: (template: DocumentTemplate) => void;
  onClose: () => void;
}

/** 새 문서 — 템플릿을 고르면 바로 만들어진다. */
export function NewDocumentModal({ open, ...props }: NewDocumentModalProps) {
  useOverlayDepth(open);
  return (
    <ModalPortal>
      <AnimatePresence>{open && <NewDocumentModalContent {...props} />}</AnimatePresence>
    </ModalPortal>
  );
}

function NewDocumentModalContent({ parentTitle, isCreating, onPick, onClose }: Omit<NewDocumentModalProps, "open">) {
  useEscapeKey(onClose);
  return (
    <>
      <motion.div
        key="new-document-backdrop"
        className="fixed inset-0 z-[70] motion-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
        onClick={onClose}
      />
      <motion.div
        key="new-document-panel"
        className="fixed inset-0 z-[70] flex items-center justify-center p-4"
        {...MODAL_MOTION}
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-document-title"
          onClick={(event) => event.stopPropagation()}
          className="w-full max-w-md rounded-xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
        >
          <h2 id="new-document-title" className="text-sm font-medium text-zinc-100">
            새 문서
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            {parentTitle ? `「${parentTitle}」 아래에 만듭니다.` : "템플릿을 고르면 바로 만들어집니다."}
          </p>

          <div className="mt-4 flex flex-col gap-1.5">
            {DOCUMENT_TEMPLATES.map((template) => {
              const Icon = TEMPLATE_ICONS[template.kind];
              return (
                <button
                  key={template.kind}
                  type="button"
                  disabled={isCreating}
                  onClick={() => onPick(template)}
                  className="flex items-center gap-3 rounded-lg border border-zinc-800 px-3 py-2.5 text-left transition-[transform,background-color,border-color] duration-150 hover:border-zinc-700 hover:bg-zinc-800/60 motion-control-press disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm text-zinc-100">{template.label}</span>
                    <span className="block text-xs text-zinc-500">{template.description}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <button type="button" onClick={onClose} className={`mt-4 w-full ${secondaryButton}`}>
            취소
          </button>
        </div>
      </motion.div>
    </>
  );
}
