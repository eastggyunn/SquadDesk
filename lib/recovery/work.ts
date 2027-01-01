import type { SavedAttachmentTarget } from "@/lib/supabase/repositories/attachments";
import type { TaskWriteInput } from "@/lib/supabase/repositories/tasks";
import type { BugWriteInput } from "@/lib/supabase/repositories/bugs";
import type { Task, Bug } from "@/lib/types";
import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
export const readyWork = createProjectCache<WorkEntry>();
import { discardRecovery, fileInfo, getRecovery, putRecovery, type Publication, type WorkEntry } from "./store";

export function savedTarget(original?: Task | Bug, restore?: WorkEntry): SavedAttachmentTarget {
  return {
    id: restore ? restore.target : original?.id,
    updatedAt: restore ? restore.version : original?.updatedAt,
    createId: restore?.createId,
    body: restore?.savedBody,
    knownAttachments: new Set(restore?.known ?? original?.attachments?.map(a => a.id)),
    recoveryKey: restore?.key ?? crypto.randomUUID(),
  };
}

export function trackSave(
  user: string | null, project: string | undefined, saved: SavedAttachmentTarget,
  payload: { kind: "task"; input: TaskWriteInput } | { kind: "bug"; input: BugWriteInput },
  pending: Map<string, File>, publications: Publication[] = []
) {
  if (!user || !project || !saved.recoveryKey) throw new Error("프로젝트 정보를 확인할 수 없습니다.");
  const key = saved.recoveryKey;
  if (!saved.id) saved.createId ??= crypto.randomUUID();
  const files = payload.input.attachments.flatMap(a => {
    const file = pending.get(a.id);
    return file ? [fileInfo(a, file)] : [];
  });
  const complete = new Set<string>();
  // 외부 링크만 유지한다. 업로드 파일의 Storage 경로와 미리보기 URL은 다시 조회한다.
  const attachments = payload.input.attachments.map(({ id, name, kind, storagePath, url }) =>
    ({ id, name, kind, url: !storagePath && !pending.has(id) && url && /^https?:\/\//i.test(url) ? url : undefined }));
  const data = { ...payload, input: { ...payload.input, attachments } } as typeof payload;
  let publishing = false;
  const record = (stage: WorkEntry["stage"]) => {
    putRecovery({
      ...data, user, project, key, modified: Date.now(), stage, target: saved.id, createId: saved.createId,
      version: saved.updatedAt, savedBody: saved.body, known: [...saved.knownAttachments],
      files: files.filter(f => !complete.has(f.id)), publications: [...publications],
    }, pending);
  };
  record("body");
  saved.progressed = false;
  saved.progress = id => {
    if (!getRecovery(key)) return;
    if (id) complete.add(id);
    record("attachment");
  };
  return {
    publish(done?: string) {
      publishing = true;
      publications = publications.filter(p => p.requestId !== done);
      if (publications.length && getRecovery(key)) record("publish");
    },
    failed() {
      if (getRecovery(key)) record(publishing ? "publish" : saved.progressed ? "attachment" : "body");
      delete saved.progress;
    },
    success() {
      delete saved.progress;
      discardRecovery(key);
    },
  };
}
