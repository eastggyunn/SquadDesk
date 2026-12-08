"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarClock, Pencil, Trash2, X } from "lucide-react";
import type { Sprint } from "@/lib/types";
import type { SprintWriteInput } from "@/lib/supabase/repositories/sprints";
import {
  addDays,
  formatSprintRange,
  getSprintPhase,
  isDatedSprint,
  sprintsFrom,
  todayString,
} from "@/lib/sprint-utils";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { ModalPortal } from "@/components/ui/modal-portal";
import { primaryButton, secondaryButton } from "@/components/ui/button-styles";
import { DatePicker } from "./date-picker";
import { Switch } from "@/components/ui/switch";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { FADE, MODAL_MOTION, SPRING } from "@/lib/motion";
import { useOverlayDepth } from "@/lib/store/overlay-store";

const SPRINT_LENGTH_DAYS = 14;

interface SprintManagerModalProps {
  open: boolean;
  sprints: Sprint[];
  error: string | null;
  onClose: () => void;
  onCreate: (input: SprintWriteInput) => Promise<boolean>;
  onUpdate: (sprintId: string, input: SprintWriteInput) => Promise<boolean>;
  onDelete: (sprintId: string) => Promise<boolean>;
  onShift: (fromSprintId: string, days: number, withTasks: boolean) => Promise<boolean>;
}

/** 폼 입력값 — 날짜는 비어 있으면 "", 기간 미정이면 undated. 저장할 때 SprintWriteInput으로 바꾼다. */
interface SprintDraft {
  name: string;
  startDate: string;
  endDate: string;
  undated: boolean;
}

export function SprintManagerModal({ open, ...props }: SprintManagerModalProps) {
  useOverlayDepth(open);
  return (
    <ModalPortal>
      <AnimatePresence>{open && <SprintManagerContent {...props} />}</AnimatePresence>
    </ModalPortal>
  );
}

/**
 * 다음 스프린트 기본값 — 가장 늦게 끝나는 스프린트 다음 날부터 2주. 과거 스프린트를 나중에 추가해도
 * 「마지막으로 만든 것」이 아니라 일정상 가장 뒤 스프린트를 기준으로 한다. 이름 번호도 가장 큰 번호 + 1.
 */
function suggestNextSprint(sprints: Sprint[]): SprintDraft {
  const latestEnd = sprints
    .filter(isDatedSprint)
    .reduce<string | null>((latest, sprint) => (!latest || sprint.endDate > latest ? sprint.endDate : latest), null);
  const startDate = latestEnd ? addDays(latestEnd, 1) : todayString();
  const maxNumber = sprints.reduce((max, sprint) => {
    const match = sprint.name.match(/(\d+)\s*$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, sprints.length);
  return {
    name: `스프린트 ${maxNumber + 1}`,
    startDate,
    endDate: addDays(startDate, SPRINT_LENGTH_DAYS - 1),
    undated: false,
  };
}

function toDraft(sprint: Sprint): SprintDraft {
  return { name: sprint.name, startDate: sprint.startDate ?? "", endDate: sprint.endDate ?? "", undated: !isDatedSprint(sprint) };
}

function SprintManagerContent({
  sprints,
  error,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onShift,
}: Omit<SprintManagerModalProps, "open">) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SprintDraft>(() => suggestNextSprint(sprints));
  const [shiftingId, setShiftingId] = useState<string | null>(null);
  const today = todayString();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  useEscapeKey(onClose);

  /** 입력이 바뀌면 이전 검사 오류는 지운다 — 날짜를 채운 뒤에도 "모두 입력하세요"가 남지 않게. */
  function updateDraft(patch: Partial<SprintDraft>) {
    setDraft((prev) => ({ ...prev, ...patch }));
    setFormError(null);
  }

  function startEdit(sprint: Sprint) {
    setEditingId(sprint.id);
    setShiftingId(null);
    setDraft(toDraft(sprint));
    setFormError(null);
  }

  function resetForm(nextSprints = sprints) {
    setEditingId(null);
    setDraft(suggestNextSprint(nextSprints));
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name || (!draft.undated && (!draft.startDate || !draft.endDate))) {
      setFormError(draft.undated ? "이름을 입력하세요." : "이름, 시작일, 종료일을 모두 입력하세요.");
      return;
    }
    if (!draft.undated && draft.endDate < draft.startDate) {
      setFormError("종료일은 시작일과 같거나 그 뒤여야 합니다.");
      return;
    }
    setIsSubmitting(true);
    const input: SprintWriteInput = draft.undated
      ? { name, startDate: null, endDate: null }
      : { name, startDate: draft.startDate, endDate: draft.endDate };
    const ok = editingId ? await onUpdate(editingId, input) : await onCreate(input);
    setIsSubmitting(false);
    if (ok) resetForm(editingId ? sprints : [...sprints, { id: "", ...input }]);
  }

  async function handleDelete(sprintId: string) {
    const ok = await onDelete(sprintId);
    setConfirmDeleteId(null);
    if (ok && editingId === sprintId) resetForm(sprints.filter((sprint) => sprint.id !== sprintId));
  }

  return (
    <>
      <motion.div
        key="sprint-backdrop"
        className="fixed inset-0 z-[60] motion-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
        onClick={onClose}
      />

      <motion.div
        key="sprint-panel"
        className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center p-4"
        {...MODAL_MOTION}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="스프린트 관리"
          className="pointer-events-auto flex max-h-[85vh] w-full max-w-lg flex-col rounded-3xl border border-zinc-800 bg-zinc-900 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-zinc-800/60 px-6 py-4">
            <h2 className="text-base font-medium text-zinc-50">스프린트 관리</h2>
            <button
              type="button"
              onClick={onClose}
              title="닫기"
              className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <ul className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
            {sprints.length === 0 && (
              <li className="px-3 py-6 text-center text-sm text-zinc-500">아직 스프린트가 없습니다. 아래에서 첫 스프린트를 만드세요.</li>
            )}
            {sprints.map((sprint) => {
              const isRunning = getSprintPhase(sprint, today) === "running";
              return (
                <li key={sprint.id}>
                <div
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${
                    editingId === sprint.id || shiftingId === sprint.id ? "bg-zinc-800/70" : "hover:bg-zinc-800/40"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                      <span className="truncate">{sprint.name}</span>
                      {isRunning && (
                        <span className="shrink-0 rounded-full bg-cyan-500/15 px-1.5 text-[11px] font-medium text-cyan-300">
                          진행 중
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-zinc-500">{formatSprintRange(sprint)}</p>
                  </div>

                  {confirmDeleteId === sprint.id ? (
                    <div className="flex shrink-0 items-center gap-1.5 text-xs">
                      <span className="text-zinc-400">삭제할까요?</span>
                      <button
                        type="button"
                        onClick={() => handleDelete(sprint.id)}
                        className="rounded-lg bg-red-500/15 px-2 py-1 font-medium text-red-400 transition-colors hover:bg-red-500/25"
                      >
                        삭제
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg px-2 py-1 text-zinc-400 transition-colors hover:bg-zinc-800"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {isDatedSprint(sprint) && (
                        <button
                          type="button"
                          onClick={() => setShiftingId(shiftingId === sprint.id ? null : sprint.id)}
                          title="이 스프린트부터 일정 일괄 이동"
                          aria-expanded={shiftingId === sprint.id}
                          className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(sprint)}
                        title="스프린트 수정"
                        className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sprint.id)}
                        title="스프린트 삭제"
                        className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <AnimatePresence initial={false}>
                  {shiftingId === sprint.id && (
                    <SprintShiftPanel
                      key="shift"
                      sprints={sprints}
                      fromSprint={sprint}
                      onCancel={() => setShiftingId(null)}
                      onShift={async (days, withTasks) => {
                        const ok = await onShift(sprint.id, days, withTasks);
                        if (ok) setShiftingId(null);
                      }}
                    />
                  )}
                </AnimatePresence>
                </li>
              );
            })}
          </ul>

          <form onSubmit={handleSubmit} className="space-y-3 border-t border-zinc-800/60 px-6 py-4">
            <p className="text-xs font-medium text-zinc-400">{editingId ? "스프린트 수정" : "새 스프린트"}</p>
            <input
              id="sprint-name"
              aria-label="스프린트 이름"
              value={draft.name}
              onChange={(event) => updateDraft({ name: event.target.value })}
              placeholder="예: 스프린트 16"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-500 focus:outline-none"
            />
            <label className="flex items-center justify-between gap-3 text-xs text-zinc-400">
              <span>기간 미정 — 일정이 아직 정해지지 않은 마일스톤</span>
              <Switch size="sm" checked={draft.undated} onChange={(undated) => updateDraft({ undated })} label="기간 미정" />
            </label>
            <AnimatePresence initial={false}>
              {!draft.undated && (
                <motion.div
                  key="dates"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0, transition: SPRING.exit }}
                  transition={SPRING.collapse}
                  className="grid grid-cols-1 gap-2 overflow-hidden sm:grid-cols-2"
                >
                  <DatePicker value={draft.startDate} onChange={(startDate) => updateDraft({ startDate })} placeholder="시작일" />
                  <DatePicker
                    value={draft.endDate}
                    onChange={(endDate) => updateDraft({ endDate })}
                    placeholder="종료일"
                    defaultMonth={draft.startDate}
                  />
                </motion.div>
              )}
            </AnimatePresence>
            {(formError ?? error) && <p className="text-xs text-red-400">{formError ?? error}</p>}
            <p className="text-[11px] text-zinc-600">스프린트를 삭제해도 작업은 지워지지 않고 백로그로 돌아갑니다.</p>
            <div className="flex justify-end gap-2">
              {editingId ? (
                <>
                  <button type="button" onClick={() => resetForm()} className={secondaryButton}>
                    취소
                  </button>
                  <button type="submit" disabled={isSubmitting} className={primaryButton}>
                    저장
                  </button>
                </>
              ) : (
                <button type="submit" disabled={isSubmitting} className={primaryButton}>
                  스프린트 추가
                </button>
              )}
            </div>
          </form>
        </div>
      </motion.div>
    </>
  );
}

/** 일정 일괄 이동 — 고른 스프린트와 그 뒤 스프린트를 한 번에 N일 민다(겹침을 피하려고 역순으로 하나씩 고칠 필요가 없다). */
function SprintShiftPanel({
  sprints,
  fromSprint,
  onCancel,
  onShift,
}: {
  sprints: Sprint[];
  fromSprint: Sprint;
  onCancel: () => void;
  onShift: (days: number, withTasks: boolean) => Promise<void>;
}) {
  const [amount, setAmount] = useState("7");
  const [direction, setDirection] = useState<"later" | "earlier">("later");
  const [withTasks, setWithTasks] = useState(true);
  const [isShifting, setIsShifting] = useState(false);
  const indicatorId = useId();
  const count = Math.floor(Math.abs(Number(amount))) || 0;
  const days = direction === "later" ? count : -count;
  const targetCount = useMemo(() => sprintsFrom(sprints, fromSprint.id).length, [sprints, fromSprint.id]);

  async function handleShift() {
    if (!days) return;
    setIsShifting(true);
    await onShift(days, withTasks);
    setIsShifting(false);
  }

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0, transition: SPRING.exit }}
      transition={SPRING.collapse}
      className="overflow-hidden"
    >
      <div className="mx-3 mb-2 mt-1 space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-1.5">
          <span>
            {fromSprint.name}부터 {targetCount}개 스프린트를
          </span>
          <input
            type="number"
            min={1}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-label="이동할 일수"
            className="w-16 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"
          />
          <span>일</span>
          <div className="flex rounded-md border border-zinc-800 p-0.5">
            {(["later", "earlier"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDirection(option)}
                aria-pressed={direction === option}
                className={`relative rounded px-2 py-0.5 transition-colors ${
                  direction === option ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {direction === option && <SegmentedIndicator layoutId={indicatorId} />}
                <span className="relative">{option === "later" ? "뒤로" : "앞으로"}</span>
              </button>
            ))}
          </div>
          <span>옮깁니다.</span>
        </div>
        {days !== 0 && isDatedSprint(fromSprint) && (
          <p className="text-zinc-500">
            예: {fromSprint.name} {formatSprintRange(fromSprint)} →{" "}
            {formatSprintRange({
              ...fromSprint,
              startDate: addDays(fromSprint.startDate, days),
              endDate: addDays(fromSprint.endDate, days),
            })}
          </p>
        )}
        <label className="flex items-center justify-between gap-3">
          <span>소속 작업의 시작일·마감일도 함께 옮기기</span>
          <Switch size="sm" checked={withTasks} onChange={setWithTasks} label="소속 작업 날짜도 이동" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={secondaryButton}>
            취소
          </button>
          <button type="button" onClick={handleShift} disabled={!days || isShifting} className={primaryButton}>
            {isShifting ? "옮기는 중..." : "일정 이동"}
          </button>
        </div>
      </div>
    </motion.div>
  );
}
