"use client";

import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { primaryButton } from "@/components/ui/button-styles";
import { CreateNamePopover } from "@/components/ui/create-name-popover";

interface AddDomainControlProps {
  onCreate: (label: string) => boolean | Promise<boolean>;
  names: string[];
  error?: string | null;
}

export function AddDomainControl(props: AddDomainControlProps) {
  const addButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" ref={addButton} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(previous => !previous)} className={primaryButton}>
        <Plus className="h-4 w-4" />업무 영역 추가
      </button>
      <CreateNamePopover anchorRef={addButton} open={open} item="업무 영역" placeholder="예: 클라이언트 프로그래밍"
        {...props} onClose={() => setOpen(false)} />
    </>
  );
}
