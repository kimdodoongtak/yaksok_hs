"use client";

import { useEffect, useId, useRef, useState, type SubmitEvent, type ReactNode } from "react";
import { useHeaderIdentity, type Identity } from "@/components/common/identity";
import { JourneyProgress } from "@/components/common/journey";
import { Badge, Button, FIELD, FieldError, Notice } from "@/components/common/ui";
import { callApi, type StartedSettings } from "@/components/create-promise/api";
import { Calendar } from "@/components/create-promise/calendar";
import { DeadlinePicker } from "@/components/create-promise/deadline-picker";
import { LeaveControl } from "@/components/leave/leave-panel";
import { formatCountdown, isUrgent, remainingMs } from "@/lib/create-promise/countdown";
import { addDays, selectDate, type DateRange } from "@/lib/create-promise/date-range";
import { resolveDeadline, toDeadlinePayload } from "@/lib/create-promise/deadline";
import { formatDuration } from "@/lib/create-promise/format";
import { classifyStartFailure, type SetupField } from "@/lib/create-promise/start-failure";
import {
  DEFAULT_DURATION_MINUTES,
  DEFAULT_END_MINUTE,
  DEFAULT_PARTICIPANT_LIMIT,
  DEFAULT_START_MINUTE,
  DURATION_SHRUNK_NOTICE,
  clampParticipantLimit,
  endAfterStartChange,
  endTimeOptions,
  fitDuration,
  startTimeOptions,
  stepDuration,
} from "@/lib/create-promise/time-options";
import {
  PARTICIPANT_LIMIT_MAX,
  PARTICIPANT_LIMIT_MIN,
  SLOT_MINUTES,
  minuteToTime,
} from "@/lib/state/start-settings";
import { DRAFT_DISCARDED_NOTICE, RELINK_NOTICE } from "@/lib/leave/confirm";
import { seoulDateOf } from "@/lib/time/seoul";

// 설정 화면 (STATE-API-02, Figma 35:76·35:278, 약속 이름 제외 — DECISION_CONFLICTS R-15)
// 카운트다운이 0이 되어도 화면에서 막지 않는다. 만료 판정은 서버가 한다

type Field = SetupField;

export const SELECT = FIELD;

export function SetupForm(props: {
  promiseId: string;
  identity: Identity; // 헤더 "닉네임 · 방장"(029 G-2)
  // 이 기기에서 방장 등록한 순간의 기기 시각 + 10분. null이면 기준값이 없어 카운트다운을 숨긴다
  localExpiresAt: number | null;
  onDone: (settings: StartedSettings) => void;
  onReset: (notice: string) => void;
  // 방장이 약속 나가기(STATE-API-08 draft 폐기)를 마쳤다(028). 상위가 저장값을 지우고 링크를 다시 조회한다
  onLeft: (notice: string) => void;
}) {
  const { promiseId, localExpiresAt } = props;
  useHeaderIdentity(props.identity);
  const [now, setNow] = useState(() => Date.now());
  const [today] = useState(() => seoulDateOf(new Date()));

  const [range, setRange] = useState<DateRange>({ start: null, end: null });
  const [dateNotice, setDateNotice] = useState<string | null>(null);
  const [startMinute, setStartMinute] = useState(DEFAULT_START_MINUTE);
  const [endMinute, setEndMinute] = useState(DEFAULT_END_MINUTE);
  const [duration, setDuration] = useState(DEFAULT_DURATION_MINUTES);
  const [durationNotice, setDurationNotice] = useState(false);
  const [limit, setLimit] = useState(DEFAULT_PARTICIPANT_LIMIT);
  const [limitText, setLimitText] = useState(String(DEFAULT_PARTICIPANT_LIMIT));
  const [deadline, setDeadline] = useState<string | null>(null);
  const [deadlineTouched, setDeadlineTouched] = useState(false);

  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const noticeTimer = useRef<number | null>(null);

  // 기기 시각 경과만으로 남은 시간을 계산한다
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const left = localExpiresAt === null ? null : remainingMs(localExpiresAt, now);

  function clearError(field: Field) {
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function pickDate(date: string) {
    const result = selectDate(range, date, today);
    setRange(result.range);
    setDateNotice(result.notice);
    clearError("dateRange");
    // 직접 수정하지 않았으면 날짜 범위에 맞춰 마감 기본값을 다시 계산한다 (TIME-13-02)
    setDeadline(
      resolveDeadline({
        range: result.range,
        now: new Date(),
        current: deadline,
        touched: deadlineTouched,
      }),
    );
  }

  function applyDailyRange(start: number, end: number) {
    setStartMinute(start);
    setEndMinute(end);
    clearError("dailyTimeRange");
    const fitted = fitDuration(duration, start, end);
    setDuration(fitted.duration);
    if (fitted.shrunk) {
      setDurationNotice(true);
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setDurationNotice(false), 3000);
    }
  }

  function changeLimit(value: number) {
    const next = clampParticipantLimit(value);
    setLimit(next);
    setLimitText(String(next));
    clearError("participantLimit");
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setFormError(null);
    const found: Partial<Record<Field, string>> = {};
    if (!range.start || !range.end) found.dateRange = "시작일과 종료일을 모두 골라 주세요.";
    const deadlinePayload = deadline ? toDeadlinePayload(deadline) : null;
    if (!deadlinePayload) found.votingDeadlineAt = "투표 마감 시각을 입력해 주세요.";
    setErrors(found);
    if (Object.keys(found).length > 0 || !range.start || !range.end || !deadlinePayload) return;

    // 정원 칸에서 Enter로 바로 제출한 경우에도 입력값을 반영한다
    const participantLimit = clampParticipantLimit(Number(limitText || PARTICIPANT_LIMIT_MIN));
    changeLimit(participantLimit);

    setPending(true);
    const result = await callApi<{ settings: StartedSettings }>(
      `/api/v1/promises/${promiseId}/start`,
      {
        method: "POST",
        body: {
          participantLimit,
          dateRange: { startDate: range.start, endDate: range.end },
          dailyTimeRange: {
            startTime: minuteToTime(startMinute),
            endTime: minuteToTime(endMinute),
          },
          durationMinutes: duration,
          votingDeadlineAt: deadlinePayload,
        },
      },
    );
    if (result.ok) {
      props.onDone(result.data.settings);
      return;
    }
    setPending(false);

    // 에러 코드로 분기한다. 저장소는 방장 세션이 없거나 더 이상 설정할 수 없을 때만 지운다
    const action = classifyStartFailure(result);
    if (action.kind === "reset") props.onReset(action.notice);
    else if (action.kind === "field") setErrors({ [action.field]: action.message });
    else setFormError(action.message);
  }

  const durationMax = endMinute - startMinute;
  const firstStart = startTimeOptions()[0];
  const lastStart = startTimeOptions().at(-1)!;
  const endOptions = endTimeOptions(startMinute);

  const countdown =
    left === null ? (
      // 다른 기기·저장소 삭제로 경과 시간 기준값이 없다. 남은 시간은 서버만 알며 만료는 410으로 판정한다
      <Badge size="status">등록 후 10분 안에 설정을 마쳐야 합니다</Badge>
    ) : (
      <span role="timer" aria-live="off">
        <Badge size="status" tone={isUrgent(left) ? "danger" : "blue"}>
          설정 시간 {formatCountdown(left)} 남음
        </Badge>
      </span>
    );

  // 약속행 설정 배치 (yaksok_hs 설정 화면 모양): 진행 단계 → 제목·남은 시간 → 흰 카드 한 장에 모든 항목
  // 한 페이지로 둔다(사용자 결정). zeus 그대로: 펼친 달력, 설정 시간 카운트다운, 투표 마감 입력(자동 기본값 + 직접 수정)
  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-card">
      <JourneyProgress stage={0} />
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h1 className="text-2xl leading-snug">새 약속 만들기</h1>
        {countdown}
      </div>
      <p className="mt-2 text-sm leading-6 text-sub">
        {props.identity ? `${props.identity.nickname}님, ` : ""}약속을 설정해 주세요.
      </p>
      <div className="mt-6 divide-y divide-line rounded-card border border-line bg-paper px-5 sm:px-6">
        <Group title="약속 날짜" desc="시작일과 종료일을 차례로 눌러 주세요.">
          <p
            className={`mb-4 rounded-field bg-bg px-4 py-3 ${range.start ? "text-base font-extrabold tabular-nums min-[360px]:text-lg" : "text-sm text-sub"}`}
          >
            {rangeText(range)}
          </p>
          <Calendar
            today={today}
            range={range}
            onSelect={pickDate}
            invalid={!!errors.dateRange}
            framed={false}
          />
          <p className="mt-3 text-xs leading-5 text-sub">오늘부터 3개월 안에서 고를 수 있어요.</p>
          {dateNotice && (
            <Notice tone="attention" role="status" className="mt-2">
              {dateNotice}
            </Notice>
          )}
          <FieldError id="dateRange-error" message={errors.dateRange} />
        </Group>

        <Group title="약속 시간대" desc="이 시간대 안에서 친구들이 가능한 시간을 골라요.">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
            <TimeSpinner
              label="시작"
              minute={startMinute}
              onUp={() => {
                const start = startMinute + SLOT_MINUTES;
                applyDailyRange(start, endAfterStartChange(start, endMinute));
              }}
              onDown={() => {
                const start = startMinute - SLOT_MINUTES;
                applyDailyRange(start, endAfterStartChange(start, endMinute));
              }}
              upDisabled={startMinute >= lastStart}
              downDisabled={startMinute <= firstStart}
            />
            <span aria-hidden="true" className="text-sub">
              →
            </span>
            <TimeSpinner
              label="종료"
              minute={endMinute}
              onUp={() => applyDailyRange(startMinute, endMinute + SLOT_MINUTES)}
              onDown={() => applyDailyRange(startMinute, endMinute - SLOT_MINUTES)}
              upDisabled={endMinute >= endOptions.at(-1)!}
              downDisabled={endMinute <= endOptions[0]}
            />
          </div>
          <FieldError id="dailyTimeRange-error" message={errors.dailyTimeRange} />
        </Group>

        <Group title="최소 소요 시간" desc="이 시간 이상 함께할 수 있는 구간을 찾아요.">
          <DurationSpinner
            minutes={duration}
            onUp={() => {
              setDuration(stepDuration(duration, SLOT_MINUTES, startMinute, endMinute));
              clearError("durationMinutes");
            }}
            onDown={() => {
              setDuration(stepDuration(duration, -SLOT_MINUTES, startMinute, endMinute));
              clearError("durationMinutes");
            }}
            upDisabled={duration >= durationMax}
            downDisabled={duration <= SLOT_MINUTES}
          />
          {durationNotice && (
            <Notice tone="attention" role="status" className="mt-2">
              {DURATION_SHRUNK_NOTICE}
            </Notice>
          )}
          <FieldError id="durationMinutes-error" message={errors.durationMinutes} />
        </Group>

        <Group
          title="정원"
          aside={
            <PillStepper
              onMinus={() => changeLimit(limit - 1)}
              onPlus={() => changeLimit(limit + 1)}
              minusDisabled={limit <= PARTICIPANT_LIMIT_MIN}
              plusDisabled={limit >= PARTICIPANT_LIMIT_MAX}
            >
              <input
                aria-label="정원 직접 입력"
                inputMode="numeric"
                className="h-full w-full bg-transparent text-center font-extrabold outline-none"
                value={limitText}
                onChange={(e) => setLimitText(e.target.value.replace(/\D/g, "").slice(0, 2))}
                onBlur={() => changeLimit(Number(limitText || PARTICIPANT_LIMIT_MIN))}
              />
            </PillStepper>
          }
        >
          <p className="text-xs leading-5 text-sub">
            방장을 포함해 {PARTICIPANT_LIMIT_MIN}~{PARTICIPANT_LIMIT_MAX}명까지 정할 수 있어요.
            <br />
            숫자를 눌러 직접 입력할 수도 있어요.
          </p>
          <FieldError id="participantLimit-error" message={errors.participantLimit} />
        </Group>

        <Group title="투표 마감" desc="마감 후에는 응답을 수정할 수 없어요.">
          <DeadlinePicker
            label="투표 마감 (한국 시간)"
            value={deadline}
            today={today}
            maxDate={range.end ? addDays(range.end, -1) : null}
            period={range.start && range.end ? { start: range.start, end: range.end } : null}
            invalid={!!errors.votingDeadlineAt}
            onChange={(value) => {
              setDeadline(value);
              setDeadlineTouched(true);
              clearError("votingDeadlineAt");
            }}
          />
          <p className="mt-2 text-xs leading-5 text-sub">
            {range.end
              ? "눌러서 마감 날짜와 시각을 바꿀 수 있어요."
              : "약속 날짜를 고르면 마감이 자동으로 채워져요."}
          </p>
          <FieldError id="votingDeadlineAt-error" message={errors.votingDeadlineAt} />
        </Group>
      </div>

      <div className="mt-6">
        <Button type="submit" disabled={pending}>
          {pending ? "시작하는 중…" : "모집 시작"}
        </Button>
      </div>
      {formError && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {formError}
        </p>
      )}

      <div className="mt-12 mb-4">
        <LeaveControl
          promiseId={promiseId}
          buttonLabel="약속 만들기 그만두기"
          look="quiet"
          hint="그만두면 지금 만들던 약속이 삭제돼요."
          resolveSituation={async () => ({ kind: "draft_host" })}
          onLeft={() => props.onLeft(DRAFT_DISCARDED_NOTICE)}
          onRelink={() => props.onReset(RELINK_NOTICE)}
        />
      </div>
    </form>
  );
}

const dotted = (ymd: string) => ymd.replaceAll("-", ".");

function rangeText({ start, end }: DateRange): string {
  if (start && end) return `${dotted(start)}\u00a0→ ${dotted(end)}`;
  if (start) return `${dotted(start)} → 종료일을 골라 주세요`;
  return "아직 고른 날짜가 없어요";
}

// 흰 카드 안의 한 묶음 (약속 날짜·하루 시간 범위·소요 시간·정원·투표 마감)
function Group(props: { title: string; desc?: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="py-6">
      <div className={`flex items-center justify-between gap-3 ${props.desc ? "mb-1" : "mb-4"}`}>
        <h2 id={id} className="text-[15px]">
          {props.title}
        </h2>
        {props.aside}
      </div>
      {props.desc && <p className="mb-4 text-xs leading-5 text-sub">{props.desc}</p>}
      {props.children}
    </div>
  );
}

const SPIN =
  "flex size-8 items-center justify-center rounded-control text-ink hover:bg-paper disabled:cursor-not-allowed disabled:text-sub/40 disabled:hover:bg-transparent";

function Chevron({ up }: { up: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 ${up ? "" : "rotate-180"}`}>
      <path d="M3.5 10 8 5.5 12.5 10" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

// 회색 칸 안의 큰 시각 + ▲▼ (30분씩)
function TimeSpinner(props: {
  label: string;
  minute: number;
  onUp: () => void;
  onDown: () => void;
  upDisabled: boolean;
  downDisabled: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between rounded-[14px] bg-bg py-2.5 pr-1 pl-3 min-[360px]:pr-1.5 min-[360px]:pl-4">
      <div className="min-w-0">
        <p className="text-xs text-sub">{props.label}</p>
        <output
          aria-label={`${props.label} 시각`}
          className="block text-xl font-extrabold whitespace-nowrap tabular-nums min-[360px]:text-2xl"
        >
          {minuteToTime(props.minute)}
        </output>
      </div>
      <div className="flex flex-col">
        <button
          type="button"
          aria-label={`${props.label} 시각 30분 늦추기`}
          className={SPIN}
          onClick={props.onUp}
          disabled={props.upDisabled}
        >
          <Chevron up />
        </button>
        <button
          type="button"
          aria-label={`${props.label} 시각 30분 앞당기기`}
          className={SPIN}
          onClick={props.onDown}
          disabled={props.downDisabled}
        >
          <Chevron up={false} />
        </button>
      </div>
    </div>
  );
}

// 시간·분 두 칸 + ▲▼ (30분씩). 버튼 이름은 zeus 그대로(소요 시간 늘리기·줄이기)
function DurationSpinner(props: {
  minutes: number;
  onUp: () => void;
  onDown: () => void;
  upDisabled: boolean;
  downDisabled: boolean;
}) {
  const hours = String(Math.floor(props.minutes / 60)).padStart(2, "0");
  const mins = String(props.minutes % 60).padStart(2, "0");
  return (
    <div className="flex items-start gap-2">
      <output
        aria-label={`소요 시간 ${formatDuration(props.minutes)}`}
        className="grid flex-1 grid-cols-2 gap-2"
      >
        {(
          [
            [hours, "시간"],
            [mins, "분"],
          ] as const
        ).map(([value, unit]) => (
          <span key={unit} className="block">
            <span className="flex h-14 items-center justify-center rounded-field bg-bg text-3xl font-extrabold tabular-nums">
              {value}
            </span>
            <span className="mt-1 block text-center text-xs text-sub">{unit}</span>
          </span>
        ))}
      </output>
      <div className="flex h-14 flex-col justify-center">
        <button
          type="button"
          aria-label="소요 시간 늘리기"
          className={SPIN}
          onClick={props.onUp}
          disabled={props.upDisabled}
        >
          <Chevron up />
        </button>
        <button
          type="button"
          aria-label="소요 시간 줄이기"
          className={SPIN}
          onClick={props.onDown}
          disabled={props.downDisabled}
        >
          <Chevron up={false} />
        </button>
      </div>
    </div>
  );
}

// 알약 모양 − [숫자] + (정원). 버튼 이름은 zeus 그대로(정원 줄이기·늘리기)
function PillStepper(props: {
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled: boolean;
  plusDisabled: boolean;
  children: ReactNode;
}) {
  const round =
    "flex size-9 items-center justify-center rounded-full text-lg text-ink hover:bg-paper disabled:cursor-not-allowed disabled:text-sub/40 disabled:hover:bg-transparent";
  return (
    <div className="flex items-center gap-1 rounded-full bg-bg p-1">
      <button
        type="button"
        aria-label="정원 줄이기"
        className={round}
        onClick={props.onMinus}
        disabled={props.minusDisabled}
      >
        −
      </button>
      <span className="flex h-9 w-12 items-center justify-center rounded-full bg-paper">
        {props.children}
      </span>
      <button
        type="button"
        aria-label="정원 늘리기"
        className={round}
        onClick={props.onPlus}
        disabled={props.plusDisabled}
      >
        +
      </button>
    </div>
  );
}

export function Section(props: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{props.title}</legend>
      {props.children}
      {props.hint && <p className="mt-1.5 text-xs text-sub">{props.hint}</p>}
    </fieldset>
  );
}

export function ReadOnlyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-field border border-line bg-paper px-4 py-2">
      <span className="block text-xs text-sub">{label}</span>
      <span>{value.replaceAll("-", ".")}</span>
    </div>
  );
}

export function Stepper(props: {
  label: string;
  value: ReactNode;
  suffix?: string;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled: boolean;
  plusDisabled: boolean;
}) {
  const button =
    "flex size-control shrink-0 items-center justify-center rounded-control border border-line bg-paper text-lg text-ink hover:bg-faint disabled:cursor-not-allowed disabled:text-sub/40 disabled:hover:bg-paper";
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={`${props.label} 줄이기`}
        className={button}
        onClick={props.onMinus}
        disabled={props.minusDisabled}
      >
        −
      </button>
      <div className="flex h-control flex-1 items-center justify-center rounded-control border border-line bg-paper px-2">
        {props.value}
        {props.suffix && <span className="ml-1 shrink-0">{props.suffix}</span>}
      </div>
      <button
        type="button"
        aria-label={`${props.label} 늘리기`}
        className={button}
        onClick={props.onPlus}
        disabled={props.plusDisabled}
      >
        +
      </button>
    </div>
  );
}
