"use client";

import { useId, useMemo, useState, type ReactNode, type SubmitEvent } from "react";
import { Button, FieldError, FOCUS_RING, Notice, SOFT_BUTTON } from "@/components/common/ui";
import { callApi } from "@/components/create-promise/api";
import { Calendar } from "@/components/create-promise/calendar";
import { DeadlinePicker } from "@/components/create-promise/deadline-picker";
import { promisePath } from "@/components/result/api-types";
import { addDays, selectDate } from "@/lib/create-promise/date-range";
import { formatDuration } from "@/lib/create-promise/format";
import {
  DURATION_SHRUNK_NOTICE,
  clampParticipantLimit,
  endAfterStartChange,
  endTimeOptions,
  fitDuration,
  startTimeOptions,
  stepDuration,
} from "@/lib/create-promise/time-options";
import {
  classifyReopenFailure,
  classifySettingsFailure,
  type ManageAction,
} from "@/lib/manage/failure";
import {
  describeReopenImpact,
  describeSettingsImpact,
  type ReopenImpact,
} from "@/lib/manage/impact";
import {
  buildReopenBody,
  buildSettingsBody,
  formFromSettings,
  isShrinkBlockedByDeadline,
  NO_CHANGE_MESSAGE,
  previewRangeChange,
  RANGE_REMOVES_NOTICE,
  RANGE_RESUBMIT_NOTICE,
  seoulLocalNow,
  SHRINK_BLOCKED_MESSAGE,
  toLocalDeadline,
  validateSettingsForm,
  type FormMode,
  type PromiseSettings,
  type SettingsForm,
} from "@/lib/manage/settings-form";
import {
  PARTICIPANT_LIMIT_MAX,
  PARTICIPANT_LIMIT_MIN,
  SLOT_MINUTES,
  minuteToTime,
  type StartSettingsField,
} from "@/lib/state/start-settings";
import { seoulDateOf } from "@/lib/time/seoul";

// 모집 중 설정 변경(STATE-API-03)과 재조율(STATE-API-06) 공용 폼 (027)
// - 현재 값은 상태 조회의 settings. 바꾼 필드만 보내고, 날짜 범위는 바꿨을 때만 dateRange(R-26)
// - 설정 변경: 정원은 현재 값보다 작게, 마감은 현재 마감보다 이르게 고를 수 없다(R-27)
// - 재조율: 새 마감 필수, 나머지는 "설정도 바꾸기"를 펼쳤을 때만 보낸다
// - 화면 검증은 서버와 같은 순수 함수(lib/manage/settings-form.ts). 최종 판정은 서버가 한다

type Errors = Partial<Record<StartSettingsField, string>>;

export function SettingsPanel({
  mode,
  promiseId,
  promiseStatus,
  current,
  activeCount,
  onSaved,
  onBack,
  onAction,
}: {
  mode: FormMode;
  promiseId: string;
  promiseStatus: string;
  current: PromiseSettings;
  activeCount: number;
  onSaved: (message: string, promiseStatus: string) => void;
  onBack: () => void;
  onAction: (action: ManageAction) => void;
}) {
  const [today] = useState(() => seoulDateOf(new Date()));
  const [nowLocal] = useState(() => seoulLocalNow(new Date()));
  const [form, setForm] = useState<SettingsForm>(() => formFromSettings(current, mode));
  const [limitText, setLimitText] = useState(String(current.participantLimit));
  const [expanded, setExpanded] = useState(mode === "settings");
  const [dateNotice, setDateNotice] = useState<string | null>(null);
  const [durationNotice, setDurationNotice] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const isSettings = mode === "settings";
  const limitMin = isSettings
    ? current.participantLimit
    : Math.max(PARTICIPANT_LIMIT_MIN, activeCount);
  const deadlineMin = isSettings ? toLocalDeadline(current.votingDeadlineAt) : nowLocal;
  const deadlineEnd = expanded ? form.endDate : current.dateRange.endDate;

  // 미리 보기는 입력이 바뀔 때마다 다시 계산한다(서버 range-change.ts와 같은 함수)
  const preview = useMemo(
    () => (expanded ? previewRangeChange(current, form, new Date()) : null),
    [current, form, expanded],
  );
  const shrinkBlocked =
    isSettings &&
    form.endDate !== null &&
    form.endDate !== current.dateRange.endDate &&
    isShrinkBlockedByDeadline(current, form.endDate);
  const noChange =
    isSettings &&
    Object.keys(
      buildSettingsBody(current, {
        ...form,
        participantLimit: clampParticipantLimit(Number(limitText || 0)),
      }),
    ).length === 0;

  function update(patch: Partial<SettingsForm>, field?: StartSettingsField) {
    setForm((prev) => ({ ...prev, ...patch }));
    if (field) setErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
  }

  function pickDate(date: string) {
    const result = selectDate({ start: form.startDate, end: form.endDate }, date, today);
    setDateNotice(result.notice);
    update({ startDate: result.range.start, endDate: result.range.end }, "dateRange");
  }

  function applyDailyRange(start: number, end: number) {
    const fitted = fitDuration(form.durationMinutes, start, end);
    setDurationNotice(fitted.shrunk);
    update(
      { startMinute: start, endMinute: end, durationMinutes: fitted.duration },
      "dailyTimeRange",
    );
  }

  function changeLimit(value: number) {
    const next = Math.max(limitMin, clampParticipantLimit(value));
    setLimitText(String(next));
    update({ participantLimit: next }, "participantLimit");
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (pending) return;
    // 정원 칸에서 Enter로 바로 저장한 경우에도 입력값을 반영한다
    const participantLimit = Math.max(limitMin, clampParticipantLimit(Number(limitText || 0)));
    const values = { ...form, participantLimit };
    changeLimit(participantLimit);

    const problem = validateSettingsForm({
      mode,
      current,
      form: values,
      changeSettings: expanded,
      now: new Date(),
      activeCount,
    });
    if (problem) {
      if (problem.field) setErrors({ [problem.field]: problem.message });
      else setFormError(problem.message);
      return;
    }

    setPending(true);
    setFormError(null);
    const result = isSettings
      ? await callApi<{ promiseStatus: string; changeImpact: ReopenImpact }>(
          promisePath(promiseId, "/settings"),
          { method: "PATCH", body: buildSettingsBody(current, values) },
        )
      : await callApi<{ promiseStatus: string; changeImpact: ReopenImpact }>(
          promisePath(promiseId, "/reopen"),
          { method: "POST", body: buildReopenBody(current, values, expanded) },
        );
    setPending(false);
    if (result.ok) {
      const impact = result.data.changeImpact;
      onSaved(
        isSettings ? describeSettingsImpact(impact) : describeReopenImpact(impact),
        result.data.promiseStatus,
      );
      return;
    }

    const action = isSettings ? classifySettingsFailure(result) : classifyReopenFailure(result);
    if (action.kind === "field") {
      setErrors({ [action.field]: action.message });
      // 현재 값이 낡았을 수 있다(다른 기기에서 먼저 바꿈·새 참여자). 폼은 그대로 두고 값만 다시 조회한다
      if (action.refetch) onAction(action);
      return;
    }
    if (action.kind === "retry") {
      setFormError(action.message);
      return;
    }
    onAction(action);
  }

  const durationMax = form.endMinute - form.startMinute;
  const startOptions = startTimeOptions();
  const endOptions = endTimeOptions(form.startMinute);
  const stepDur = (delta: number) =>
    update(
      {
        durationMinutes: stepDuration(
          form.durationMinutes,
          delta,
          form.startMinute,
          form.endMinute,
        ),
      },
      "durationMinutes",
    );

  return (
    <form onSubmit={submit} noValidate>
      <h2 className="text-base font-extrabold">{isSettings ? "설정 변경" : "다시 열기(재조율)"}</h2>
      <p className="mt-1 text-xs leading-5 text-sub">
        {isSettings
          ? "정원은 늘리고, 마감은 미룰 수 있어요."
          : "새 마감을 정하면 다시 모집을 시작해요."}
      </p>
      {!isSettings && promiseStatus === "confirmed" && (
        <Notice tone="attention" role="note" className="mt-3">
          확정된 일정이 해제돼요.
        </Notice>
      )}

      <div className="mt-3 divide-y divide-line border-t border-line">
        <Block
          title={isSettings ? "응답 마감" : "새 응답 마감"}
          hint={isSettings ? "지금 마감보다 이르게 바꿀 수 없어요." : "꼭 정해야 해요."}
        >
          <DeadlinePicker
            label={isSettings ? "응답 마감 (한국 시간)" : "새 응답 마감 (한국 시간)"}
            value={form.deadline}
            today={today}
            minDate={deadlineMin.slice(0, 10)}
            maxDate={deadlineEnd ? addDays(deadlineEnd, -1) : null}
            period={
              form.startDate && deadlineEnd ? { start: form.startDate, end: deadlineEnd } : null
            }
            invalid={!!errors.votingDeadlineAt}
            compact
            onChange={(value) => update({ deadline: value }, "votingDeadlineAt")}
          />
          <FieldError id="manage-votingDeadlineAt-error" message={errors.votingDeadlineAt} />
        </Block>

        {!isSettings && (
          <button
            type="button"
            aria-expanded={expanded}
            className={`flex w-full items-center justify-between py-3.5 text-sm font-bold text-blue ${FOCUS_RING}`}
            onClick={() => {
              setExpanded((v) => !v);
              setErrors({});
            }}
          >
            {expanded ? "설정은 그대로 두기" : "설정도 바꾸기"}
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`}
            >
              <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
        )}

        {expanded && (
          <>
            <Block
              title="약속 날짜"
              aside={
                <span className="text-sm font-bold whitespace-nowrap tabular-nums">
                  {form.startDate ? md(form.startDate) : "시작일"}
                  {" – "}
                  {form.endDate ? md(form.endDate) : "종료일"}
                </span>
              }
            >
              <Calendar
                today={today}
                range={{ start: form.startDate, end: form.endDate }}
                onSelect={pickDate}
                invalid={!!errors.dateRange || shrinkBlocked}
                framed={false}
                compact
              />
              {dateNotice && (
                <Notice tone="attention" role="status" className="mt-2">
                  {dateNotice}
                </Notice>
              )}
              {shrinkBlocked ? (
                <p role="alert" className="mt-2 text-xs leading-5 text-danger">
                  {SHRINK_BLOCKED_MESSAGE}
                </p>
              ) : (
                <FieldError id="manage-dateRange-error" message={errors.dateRange} />
              )}
            </Block>

            <Block title="약속 시간대">
              <div className="flex items-center gap-1.5">
                <TimeBox
                  label="시작"
                  minute={form.startMinute}
                  onUp={() => {
                    const start = form.startMinute + SLOT_MINUTES;
                    applyDailyRange(start, endAfterStartChange(start, form.endMinute));
                  }}
                  onDown={() => {
                    const start = form.startMinute - SLOT_MINUTES;
                    applyDailyRange(start, endAfterStartChange(start, form.endMinute));
                  }}
                  upDisabled={form.startMinute >= startOptions.at(-1)!}
                  downDisabled={form.startMinute <= startOptions[0]}
                />
                <span aria-hidden="true" className="text-xs text-sub">
                  –
                </span>
                <TimeBox
                  label="종료"
                  minute={form.endMinute}
                  onUp={() => applyDailyRange(form.startMinute, form.endMinute + SLOT_MINUTES)}
                  onDown={() => applyDailyRange(form.startMinute, form.endMinute - SLOT_MINUTES)}
                  upDisabled={form.endMinute >= endOptions.at(-1)!}
                  downDisabled={form.endMinute <= endOptions[0]}
                />
              </div>
              <FieldError id="manage-dailyTimeRange-error" message={errors.dailyTimeRange} />
              {preview && (preview.removesSlots || preview.requiresResubmit) && (
                <Notice tone="attention" role="status" className="mt-2">
                  <div className="space-y-1">
                    <p className="font-bold">저장하면 이렇게 바뀌어요</p>
                    {preview.removesSlots && <p>· {RANGE_REMOVES_NOTICE}</p>}
                    {preview.requiresResubmit && <p>· {RANGE_RESUBMIT_NOTICE}</p>}
                  </div>
                </Notice>
              )}
            </Block>

            <Block
              title="최소 소요 시간"
              aside={
                <Pill
                  name="소요 시간"
                  onMinus={() => stepDur(-SLOT_MINUTES)}
                  onPlus={() => stepDur(SLOT_MINUTES)}
                  minusDisabled={form.durationMinutes <= SLOT_MINUTES}
                  plusDisabled={form.durationMinutes >= durationMax}
                >
                  <output>{formatDuration(form.durationMinutes)}</output>
                </Pill>
              }
            >
              {durationNotice && (
                <Notice tone="attention" role="status">
                  {DURATION_SHRUNK_NOTICE}
                </Notice>
              )}
              <FieldError id="manage-durationMinutes-error" message={errors.durationMinutes} />
            </Block>

            <Block
              title="정원"
              hint={
                isSettings
                  ? "방장 포함 · 줄일 수는 없어요."
                  : `방장 포함 · ${activeCount}명보다 적게는 안 돼요.`
              }
              aside={
                <Pill
                  name="정원"
                  onMinus={() => changeLimit(form.participantLimit - 1)}
                  onPlus={() => changeLimit(form.participantLimit + 1)}
                  minusDisabled={form.participantLimit <= limitMin}
                  plusDisabled={form.participantLimit >= PARTICIPANT_LIMIT_MAX}
                >
                  <input
                    aria-label="정원 직접 입력"
                    inputMode="numeric"
                    className="w-6 bg-transparent text-right outline-none"
                    value={limitText}
                    onChange={(e) => setLimitText(e.target.value.replace(/\D/g, "").slice(0, 2))}
                    onBlur={() => changeLimit(Number(limitText || 0))}
                  />
                  <span>명</span>
                </Pill>
              }
            >
              <FieldError id="manage-participantLimit-error" message={errors.participantLimit} />
            </Block>
          </>
        )}
      </div>

      <div className="mt-1 grid grid-cols-[2fr_3fr] gap-2 border-t border-line pt-4">
        <Button variant="secondary" className={SOFT_BUTTON} disabled={pending} onClick={onBack}>
          돌아가기
        </Button>
        <Button
          type="submit"
          className="!h-11 !rounded-xl"
          disabled={pending || shrinkBlocked || noChange}
        >
          {pending ? "저장하는 중…" : isSettings ? "변경 저장" : "다시 열기"}
        </Button>
      </div>
      {noChange && <p className="mt-2 text-center text-xs text-sub">{NO_CHANGE_MESSAGE}</p>}
      {formError && (
        <p role="alert" className="mt-2 text-xs leading-5 text-danger">
          {formError}
        </p>
      )}
    </form>
  );
}

const md = (ymd: string) => `${ymd.slice(5, 7)}.${ymd.slice(8, 10)}`;

// 설정 한 묶음: 제목(왼쪽) + 값 조절(오른쪽, 있으면), 아래 한 줄 안내, 그 아래 내용
// 사이드바 「약속 일정」 카드처럼 14px 제목 · 12px 안내 · 위아래 16px로 맞춘다
function Block(props: { title: string; hint?: string; aside?: ReactNode; children?: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="py-4">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h3 id={id} className="min-w-0 text-sm font-bold">
          {props.title}
        </h3>
        {props.aside}
      </div>
      {props.hint && <p className="mt-1 text-xs leading-5 text-sub">{props.hint}</p>}
      {props.children && <div className="mt-3 empty:hidden">{props.children}</div>}
    </div>
  );
}

const ROUND =
  "flex size-8 shrink-0 items-center justify-center rounded-full text-base text-ink hover:bg-paper disabled:cursor-not-allowed disabled:text-sub/40 disabled:hover:bg-transparent";

// 알약 − 값 + (소요 시간·정원). 버튼 이름은 zeus 그대로(OO 줄이기·늘리기)
function Pill(props: {
  name: string;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled: boolean;
  plusDisabled: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex shrink-0 items-center rounded-full bg-bg p-0.5">
      <button
        type="button"
        aria-label={`${props.name} 줄이기`}
        className={ROUND}
        onClick={props.onMinus}
        disabled={props.minusDisabled}
      >
        −
      </button>
      <span className="flex min-w-16 items-center justify-center text-sm font-extrabold tabular-nums">
        {props.children}
      </span>
      <button
        type="button"
        aria-label={`${props.name} 늘리기`}
        className={ROUND}
        onClick={props.onPlus}
        disabled={props.plusDisabled}
      >
        +
      </button>
    </div>
  );
}

// 회색 칸: 작은 라벨 + 시각, 오른쪽 ▲▼ (30분씩)
function TimeBox(props: {
  label: string;
  minute: number;
  onUp: () => void;
  onDown: () => void;
  upDisabled: boolean;
  downDisabled: boolean;
}) {
  const arrow =
    "flex h-5 w-7 items-center justify-center rounded text-ink hover:bg-paper disabled:cursor-not-allowed disabled:text-sub/40 disabled:hover:bg-transparent";
  return (
    <div className="flex h-12 min-w-0 flex-1 items-center justify-between rounded-xl bg-bg pr-1 pl-3">
      <div className="min-w-0 leading-tight">
        <p className="text-[11px] text-sub">{props.label}</p>
        <output
          aria-label={`${props.label} 시각`}
          className="block text-[15px] font-extrabold tabular-nums"
        >
          {minuteToTime(props.minute)}
        </output>
      </div>
      <div className="flex flex-col">
        <button
          type="button"
          aria-label={`${props.label} 시각 30분 늦추기`}
          className={arrow}
          onClick={props.onUp}
          disabled={props.upDisabled}
        >
          <Chevron up />
        </button>
        <button
          type="button"
          aria-label={`${props.label} 시각 30분 앞당기기`}
          className={arrow}
          onClick={props.onDown}
          disabled={props.downDisabled}
        >
          <Chevron up={false} />
        </button>
      </div>
    </div>
  );
}

function Chevron({ up }: { up: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3.5 ${up ? "" : "rotate-180"}`}>
      <path d="M3.5 10 8 5.5 12.5 10" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
