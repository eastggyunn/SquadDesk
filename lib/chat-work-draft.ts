import { createProjectCache } from "@/lib/supabase/hooks/project-cache";

// 메시지 본문은 URL이나 영구 저장소에 넣지 않는다. 로그아웃할 때 함께 비운다.
export type ChatWorkDraft = { title: string; body: string; projectId: string | null };
export const chatWorkDrafts = createProjectCache<ChatWorkDraft>();
