"use client";

import { useCallback, useEffect, useState } from "react";
import type { DocumentTaskLink } from "@/lib/types";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { useLatestRequest } from "@/lib/supabase/hooks/use-latest-request";
import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
import * as documentsRepo from "@/lib/supabase/repositories/documents";
import { sameDocumentTaskLink as sameLink } from "@/lib/documents";

export interface UseDocumentTaskLinksResult {
  links: DocumentTaskLink[];
  error: string | null;
  link: (link: DocumentTaskLink) => Promise<void>;
  unlink: (link: DocumentTaskLink) => Promise<void>;
}

const linksCache = createProjectCache<DocumentTaskLink[]>();

/** 프로젝트의 문서 ↔ 작업 연결. 작업 서랍과 문서 화면이 같이 쓴다. 연결·해제는 화면에 먼저 반영하고 실패하면 되돌린다. */
export function useSupabaseDocumentTaskLinks(projectId: string | null, userId: string | null): UseDocumentTaskLinksResult {
  const [links, setLinks] = useState<DocumentTaskLink[]>(() => (projectId ? (linksCache.get(projectId) ?? []) : []));
  const [error, setError] = useState<string | null>(null);
  const beginRequest = useLatestRequest();

  const commit = useCallback(
    (update: (prev: DocumentTaskLink[]) => DocumentTaskLink[]) =>
      setLinks((prev) => {
        const next = update(prev);
        if (projectId) linksCache.set(projectId, next);
        return next;
      }),
    [projectId]
  );

  const refetch = useCallback(async () => {
    const { isCurrent, signal } = beginRequest();
    if (!projectId) {
      setLinks([]);
      return;
    }
    setLinks(linksCache.get(projectId) ?? []);
    try {
      const rows = await documentsRepo.listDocumentTaskLinks(withAbortSignal(getBrowserSupabaseClient(), signal), projectId);
      if (!isCurrent()) return;
      linksCache.set(projectId, rows);
      setLinks(rows);
    } catch {
      if (isCurrent()) setError("문서 연결 정보를 불러오지 못했습니다.");
    }
  }, [projectId, beginRequest]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function link(target: DocumentTaskLink) {
    if (!projectId || !userId) return;
    setError(null);
    commit((prev) => (prev.some((item) => sameLink(item, target)) ? prev : [...prev, target]));
    try {
      await documentsRepo.linkDocumentTask(getBrowserSupabaseClient(), projectId, userId, target);
    } catch {
      setError("문서를 연결하지 못했습니다. 보관된 프로젝트인지 확인해주세요.");
      commit((prev) => prev.filter((item) => !sameLink(item, target)));
    }
  }

  async function unlink(target: DocumentTaskLink) {
    if (!projectId) return;
    setError(null);
    commit((prev) => prev.filter((item) => !sameLink(item, target)));
    try {
      await documentsRepo.unlinkDocumentTask(getBrowserSupabaseClient(), projectId, target);
    } catch {
      setError("문서 연결을 해제하지 못했습니다.");
      await refetch();
    }
  }

  return { links, error, link, unlink };
}
