"use client";

import { Fragment, type ReactNode } from "react";
import { useActiveProject } from "@/lib/supabase/use-active-project";

export function ProjectContent({ children }: { children: ReactNode }) {
  const { activeProject } = useActiveProject();
  return <Fragment key={activeProject?.id ?? "none"}>{children}</Fragment>;
}
