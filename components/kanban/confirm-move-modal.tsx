"use client";

import { useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { primaryButton, secondaryButton } from "@/components/ui/button-styles";
import { FADE, MODAL_MOTION } from "@/lib/motion";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { ModalPortal } from "@/components/ui/modal-portal";

interface ConfirmMoveModalProps {
  open: boolean;
  targetLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmMoveModal({ open, targetLabel, onCancel, onConfirm }: ConfirmMoveModalProps) {
  return (
    <ModalPortal open={open}>
      <AnimatePresence>
        {open && <ConfirmMoveModalContent targetLabel={targetLabel} onCancel={onCancel} onConfirm={onConfirm} />}
      </AnimatePresence>
    </ModalPortal>
  );
}

function ConfirmMoveModalContent({
  targetLabel,
  onCancel,
  onConfirm,
}: Omit<ConfirmMoveModalProps, "open">) {
  const background = useRef<number | null>(null);
  const outside = useRef(false);
  useEscapeKey(onCancel);
  return (
    <>
      <motion.div
        key="confirm-backdrop"
        className="fixed inset-0 z-[60] motion-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
      />

      <motion.div
        key="confirm-panel"
        onPointerDown={(event) => {
          outside.current = false;
          background.current = event.target === event.currentTarget && event.button === 0 ? event.pointerId : null;
        }}
        onPointerCancel={() => { background.current = null; }}
        onPointerUp={(event) => {
          outside.current = background.current === event.pointerId && event.target === event.currentTarget;
          background.current = null;
        }}
        onClick={(event) => {
          if (outside.current && event.target === event.currentTarget) onCancel();
          outside.current = false;
        }}
        className="fixed inset-0 z-[60] flex items-center justify-center p-4"
        {...MODAL_MOTION}
      >
        <div
          role="alertdialog"
          aria-label="작업 이동 확인"
          aria-modal="true"
          className="w-full max-w-xs rounded-xl border border-zinc-800 bg-zinc-900 p-5 text-center shadow-2xl"
        >
          <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-400">
            <ArrowRight className="h-5 w-5" />
          </span>
          <p className="mt-3 text-sm text-zinc-200">
            정말로 <span className="font-medium text-zinc-50">{targetLabel}</span> 단계로
            이동하시겠습니까?
          </p>

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className={`flex-1 ${secondaryButton}`}
            >
              취소
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`flex-1 ${primaryButton}`}
            >
              확인
            </button>
          </div>
        </div>
      </motion.div>
    </>
  );
}
