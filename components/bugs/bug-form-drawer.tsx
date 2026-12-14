"use client";

import type { ChatWorkDraft } from "@/lib/chat-work-draft";

import type { Bug } from "@/lib/types";
import { SlideOverPanel } from "@/components/ui/slide-over-panel";
import { BugForm, type BugFormValues } from "./bug-form";

export type { BugFormValues } from "./bug-form";

interface BugFormDrawerProps {
  open: boolean;
  mode: "create" | "edit";
  bug?: Bug;
  source?: ChatWorkDraft;
  projectId?: string | null;
  onClose: () => void;
  onSubmit: (values: BugFormValues) => void | Promise<void>;
  onRequestDelete?: () => void;
}

export function BugFormDrawer({
  open,
  mode,
  bug,
  source,
  projectId,
  onClose,
  onSubmit,
  onRequestDelete,
}: BugFormDrawerProps) {
  return (
    <SlideOverPanel
      open={open}
      onClose={onClose}
      ariaLabel={mode === "create" ? "새 버그 리포트 작성" : "버그 리포트 수정"}
    >
      <BugForm
        mode={mode}
        bug={bug}
        source={source}
        projectId={projectId}
        onClose={onClose}
        onSubmit={onSubmit}
        onRequestDelete={onRequestDelete}
      />
    </SlideOverPanel>
  );
}
