"use client";
import { recoveryFiles, type WorkEntry } from "@/lib/recovery/store";

import { useBugMembers } from "./use-bug-members";
import { isImeComposing } from "@/lib/ime";
import type { ChatWorkDraft } from "@/lib/chat-work-draft";

import { useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import type { Attachment, Bug, BugSeverity, BugStatus } from "@/lib/types";
import { AttachmentPicker } from "@/components/kanban/attachment-picker";
import { useAttachmentUploadState } from "@/lib/hooks/use-attachment-upload-state";
import { primaryButton, secondaryButton } from "@/components/ui/button-styles";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { useProjectBuilds } from "@/lib/supabase/hooks/use-project-builds";
import { buildTitle, buildDownloadHref } from "@/lib/supabase/repositories/builds";
import { useLinkableTasks } from "@/lib/supabase/hooks/use-linkable-tasks";

export interface BugFormValues {
  assigneeId?: string;
  assignee?: { name: string; role: string };
  title: string;
  severity: BugSeverity;
  location: string;
  status: BugStatus;
  reproductionSteps: string;
  consoleLog: string;
  attachments: Attachment[];
  /** 아직 Storage에 올라가지 않은 로컬 파일(attachment id -> File). Supabase 모드에서만 채워진다. */
  pendingFiles: Map<string, File>;
  /** 연결할 작업 id. Supabase 모드에서만 폼에 노출된다. */
  taskId?: string;
  foundBuildId?: string;
  fixedBuildId?: string;
}

const SEVERITIES: BugSeverity[] = ["Blocker", "High", "Medium", "Low"];
const STATUSES: BugStatus[] = ["Open", "In Progress", "Resolved", "Closed"];

const FIELD_CLASSNAME =
  "mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-3 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-500 focus:outline-none";

const LOCATION_SUGGESTIONS = ["로비", "인게임 맵", "인벤토리", "상점", "결과 화면", "설정 메뉴"];

export interface BugFormProps {
  recovery?: WorkEntry;
  mode: "create" | "edit";
  bug?: Bug;
  source?: ChatWorkDraft;
  /** Supabase 모드의 활성 프로젝트 id. 로컬 데모에서는 undefined. */
  projectId?: string | null;
  onClose: () => void;
  onSubmit: (values: BugFormValues) => void | Promise<void>;
  onRequestDelete?: () => void;
}

export function BugForm({ recovery, mode, bug, source, projectId, onClose, onSubmit, onRequestDelete }: BugFormProps) {
  const [severity, setSeverity] = useState<BugSeverity>(bug?.severity ?? "Medium");
  const { members, error: membersError } = useBugMembers(projectId ?? null);
  const [assigneeId, setAssigneeId] = useState(bug?.assigneeId ?? "");
  const [status, setStatus] = useState<BugStatus>(bug?.status ?? "Open");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isSupabaseMode = projectId !== undefined;
  const [foundBuildId, setFoundBuildId] = useState(bug?.foundBuildId ?? "");
  const [fixedBuildId, setFixedBuildId] = useState(bug?.fixedBuildId ?? "");
  const { builds, error: buildsError } = useProjectBuilds(projectId ?? null,
    [bug?.foundBuildId, bug?.fixedBuildId].filter((id): id is string => !!id));
  const [taskSearch, setTaskSearch] = useState("");
  const [selectedTask, setSelectedTask] = useState({ id: bug?.taskId ?? "", title: "연결된 작업" });
  const { tasks: taskOptions, error: taskError } = useLinkableTasks(projectId ?? null, taskSearch.trim(), selectedTask.id || undefined);
  const {
    attachments,
    setAttachments,
    pendingFiles,
    uploadError,
    handleFilesAdded,
    uploadStates,
    isUploading,
    retryUpload,
    handleDownload,
    resolvePreviewUrl,
  } = useAttachmentUploadState(bug?.attachments ?? [], {
    recovered: recovery && recoveryFiles(recovery.key),
    stageProjectId: isSupabaseMode ? projectId : null,
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || isUploading) return;
    const formData = new FormData(event.currentTarget);

    const title = String(formData.get("title") ?? "").trim();
    const location = String(formData.get("location") ?? "").trim();
    const reproductionSteps = String(formData.get("reproductionSteps") ?? "").trim();
    if (!title || !location || !reproductionSteps) return setSubmitError("제목, 발생 위치와 재현 단계를 입력해 주세요.");
    const member = members.find(m => m.id === assigneeId);
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await onSubmit({
        title,
        assigneeId: assigneeId || undefined,
        assignee: member && { name: member.name, role: member.role },
        severity,
        location,
        status,
        reproductionSteps,
        consoleLog: String(formData.get("consoleLog") ?? ""),
        attachments,
        pendingFiles,
        taskId: selectedTask.id || undefined,
        foundBuildId: foundBuildId || undefined,
        fixedBuildId: fixedBuildId || undefined,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "저장하지 못했습니다. 다시 시도해주세요.");
      setIsSubmitting(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-medium text-zinc-50">
          {mode === "create" ? "새 버그 리포트 작성" : "버그 리포트 수정"}
        </h2>
        <button
          type="button"
          aria-label="버그 편집창 닫기"
          onClick={onClose}
          disabled={isSubmitting}
          className="rounded-md p-1.5 text-zinc-500 transition-transform duration-150 hover:bg-zinc-800 hover:text-zinc-200 motion-icon-press disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} aria-busy={isSubmitting} className="mt-5">
        <fieldset disabled={isSubmitting} className="min-w-0 space-y-5">
        <div>
          <label htmlFor="title" className="text-sm font-medium text-zinc-400">
            버그 제목
          </label>
          <input
            id="title"
            name="title"
            required
            defaultValue={bug?.title ?? source?.title}
            placeholder="예: 사망 시 루팅한 아이템이 증발하지 않는 버그"
            className={FIELD_CLASSNAME}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="severity" className="text-sm font-medium text-zinc-400">
              치명도
            </label>
            <Select
              id="severity"
              value={severity}
              onChange={(next) => setSeverity(next as BugSeverity)}
              options={SEVERITIES.map((level) => ({ value: level, label: level }))}
              className={FIELD_CLASSNAME}
            />
          </div>

          <div>
            <label htmlFor="status" className="text-sm font-medium text-zinc-400">
              상태
            </label>
            <Select
              id="status"
              value={status}
              onChange={(next) => setStatus(next as BugStatus)}
              options={STATUSES.map((option) => ({ value: option, label: option }))}
              className={FIELD_CLASSNAME}
            />
          </div>
        </div>

        <div>
          <label htmlFor="bug-assignee" className="text-sm text-zinc-400">담당자</label>
          <Select id="bug-assignee" className={FIELD_CLASSNAME} value={assigneeId} onChange={setAssigneeId}
            options={[{ value: "", label: "미배정" },
              ...(assigneeId && !members.some(m => m.id === assigneeId)
                ? [{ value: assigneeId, label: bug?.assignee?.name ?? "담당자 확인 중" }] : []),
              ...members.map(m => ({ value: m.id, label: m.label }))]} />
          {membersError && <p role="alert" className="text-sm text-rose-400">{membersError}</p>}
          {bug && <p className="mt-2 text-xs text-zinc-400">등록자 · {bug.reporter.name}</p>}
        </div>

        <div>
          <label htmlFor="location" className="text-sm font-medium text-zinc-400">
            발생 위치
          </label>
          <Combobox
            id="location"
            name="location"
            required
            defaultValue={bug?.location}
            placeholder="예: 로비, 인게임 맵, 인벤토리"
            suggestions={LOCATION_SUGGESTIONS}
            className={FIELD_CLASSNAME}
          />
        </div>

        {isSupabaseMode && (
          <div>
            <label htmlFor="taskId" className="text-sm font-medium text-zinc-400">
              연결 작업 <span className="text-zinc-600">(선택)</span>
            </label>
            <input
              aria-label="연결할 작업 제목 검색"
              placeholder="작업 제목으로 검색"
              className={FIELD_CLASSNAME}
              value={taskSearch}
              maxLength={100}
              onChange={(event) => setTaskSearch(event.target.value)}
              onKeyDown={(event) => {
                if (isImeComposing(event)) return;
                if (event.key === "Enter") event.preventDefault();
              }}
            />
            <Select
              id="taskId"
              name="taskId"
              value={selectedTask.id}
              onChange={(id) => setSelectedTask({ id, title: taskOptions.find((task) => task.id === id)?.title ?? "" })}
              options={[
                { value: "", label: "연결 안 함" },
                ...(selectedTask.id && !taskOptions.some(({ id }) => id === selectedTask.id)
                  ? [{ value: selectedTask.id, label: selectedTask.title }] : []),
                ...taskOptions.map((task) => ({ value: task.id, label: task.title })),
              ]}
              className={FIELD_CLASSNAME}
            />
          </div>
        )}

        {taskError && <p role="alert" className="text-sm text-red-400">{taskError}</p>}
        {buildsError && <p role="alert" className="text-sm text-red-400">{buildsError}</p>}
        {(builds.length > 0 || foundBuildId || fixedBuildId) && ([
          ["foundBuildId", "발견 빌드", foundBuildId, setFoundBuildId],
          ["fixedBuildId", "수정 빌드", fixedBuildId, setFixedBuildId],
        ] as const).map(([id, label, value, onChange]) => (
          <div key={id}>
            <label htmlFor={id} className="text-sm font-medium text-zinc-400">{label}</label>
            {value && <a href={buildDownloadHref(value)} className="ml-3 text-xs text-cyan-400">다운로드</a>}
            <Select id={id} name={id} value={value} onChange={onChange} className={FIELD_CLASSNAME}
              options={[
                { value: "", label: "연결 안 함" },
                ...(value && !builds.some(b => b.id === value) ? [{ value, label: "기존 연결 유지" }] : []),
                ...builds.map(b => ({ value: b.id, label: b.version_label + " · " + buildTitle(b) })),
              ]} />
          </div>
        ))}

        <div>
          <label htmlFor="reproductionSteps" className="text-sm font-medium text-zinc-400">
            재현 단계 (Steps to Reproduce)
          </label>
          <textarea
            id="reproductionSteps"
            name="reproductionSteps"
            required
            rows={5}
            defaultValue={bug?.reproductionSteps ?? source?.body}
            placeholder={"1. \n2. \n3. "}
            className={`${FIELD_CLASSNAME} resize-none`}
          />
        </div>

        <div>
          <label htmlFor="consoleLog" className="text-sm font-medium text-zinc-400">
            Unity 에디터 콘솔 로그
          </label>
          <textarea
            id="consoleLog"
            name="consoleLog"
            rows={5}
            defaultValue={bug?.consoleLog}
            placeholder="NullReferenceException: ..."
            className="mt-1.5 w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 font-mono text-xs text-emerald-400 placeholder:text-zinc-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div>
          <span className="text-sm font-medium text-zinc-400">스크린샷 / 첨부파일</span>
          <div className="mt-1.5">
            {isSupabaseMode && !projectId ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-400">
                활성 프로젝트가 없어 첨부파일을 업로드할 수 없습니다.
              </p>
            ) : (
              <AttachmentPicker
                attachments={attachments}
                onChange={setAttachments}
                dropzoneLabel="스크린샷을 드래그하거나 클릭해서 첨부"
                dropzoneHint="이미지, 로그 파일 등"
                disabled={isSubmitting}
                onFilesAdded={isSupabaseMode ? handleFilesAdded : undefined}
                onDownload={isSupabaseMode ? handleDownload : undefined}
                onResolvePreviewUrl={isSupabaseMode ? resolvePreviewUrl : undefined}
                uploadStates={isSupabaseMode ? uploadStates : undefined}
                onRetryUpload={isSupabaseMode ? retryUpload : undefined}
              />
            )}
            {uploadError && <p className="mt-2 text-sm text-red-400">{uploadError}</p>}
          </div>
        </div>

        {submitError && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
            {submitError}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-2">
          {mode === "edit" && onRequestDelete ? (
            <button
              type="button"
              onClick={onRequestDelete}
              disabled={isSubmitting}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3.5 py-2.5 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/10 motion-control-press disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              삭제
            </button>
          ) : (
            <span />
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className={secondaryButton}
            >
              취소
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isUploading}
              className={primaryButton}
            >
              {isSubmitting ? "저장 중..." : isUploading ? "파일 올리는 중..." : submitError ? "다시 시도" : mode === "create" ? "버그 등록" : "저장"}
            </button>
          </div>
        </div>
        </fieldset>
      </form>
    </div>
  );
}
