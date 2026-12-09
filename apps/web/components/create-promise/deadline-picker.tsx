"use client";

import { useId, useState } from "react";
import { Button, FOCUS_RING } from "@/components/common/ui";
import { Calendar } from "@/components/create-promise/calendar";

// 투표 마감 선택 (약속행 모양). 브라우저 기본 datetime-local 창 대신 앱 달력 + 시각 직접 입력으로 고른다
// 값 형식·규칙은 zeus 그대로다: "YYYY-MM-DDTHH:mm"(한국 시간), 날짜는 오늘 ~ maxDate(마지막 날 전날)
// 지금보다 이후인지는 서버가 판정한다(STATE-API-02 votingDeadlineAt)

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function formatDeadlineLabel(value: string): string {
  const [ymd, hhmm] = value.split("T");
  const d = new Date(`${ymd}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WEEKDAYS[d.getUTCDay()]}) ${hhmm}`;
}

// 숫자만 받아 "HH:MM"으로 맞춘다. 예: "2250" → "22:50", "9" → "9"
function formatTyped(input: string): string {
  const digits = input.replace(/\D/g, "").slice(0, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export function DeadlinePicker(props: {
  label: string;
  value: string | null;
  today: string;
  minDate?: string; // 이 날짜 앞은 고를 수 없다(없으면 오늘부터)
  maxDate: string | null; // null이면 약속 날짜를 아직 안 골라 고를 수 없다
  period: { start: string; end: string } | null; // 달력에 표시할 약속 기간
  invalid?: boolean;
  compact?: boolean; // 달력 월 제목을 작게
  onChange: (value: string) => void;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const disabled = props.maxDate === null;
  const shown = props.value
    ? formatDeadlineLabel(props.value)
    : disabled
      ? "약속 날짜를 먼저 골라 주세요"
      : "마감 날짜와 시각을 골라 주세요";

  return (
    <div>
      <button
        type="button"
        aria-label={`${props.label}: ${shown}`}
        aria-expanded={open}
        aria-controls={panelId}
        data-value={props.value ?? ""}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-field w-full items-center justify-between rounded-field border bg-bg px-4 text-left text-base disabled:cursor-not-allowed disabled:text-sub sm:text-sm ${
          props.invalid ? "border-danger text-danger" : "border-line"
        } ${open ? "border-blue bg-paper" : ""} ${FOCUS_RING}`}
      >
        <span className={props.value ? "font-bold" : "text-sub"}>{shown}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0 text-sub">
          <rect
            x="3"
            y="4.5"
            width="14"
            height="12"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path d="M3 8.5h14M7 2.5v4M13 2.5v4" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>

      {open && !disabled && (
        <DeadlinePanel
          id={panelId}
          value={props.value}
          today={props.today}
          minDate={props.minDate}
          compact={props.compact}
          maxDate={props.maxDate!}
          period={props.period}
          onChange={props.onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

// 펼친 창. 열 때마다 새로 그려 직접 입력 칸이 현재 값에서 시작한다
function DeadlinePanel(props: {
  id: string;
  value: string | null;
  today: string;
  minDate?: string;
  compact?: boolean;
  maxDate: string;
  period: { start: string; end: string } | null;
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  const date = props.value?.slice(0, 10) ?? null;
  const time = props.value?.slice(11, 16) ?? "18:00"; // 기본 시각 (lib/create-promise/deadline.ts)
  const [typed, setTyped] = useState(time);
  const typedInvalid = typed.length === 5 && !HHMM.test(typed);

  return (
    <div
      id={props.id}
      className="mt-3 space-y-5 rounded-card border border-line bg-paper p-3 min-[360px]:p-4"
    >
      <Calendar
        today={props.today}
        range={{ start: date, end: date }}
        minDate={props.minDate}
        maxDate={props.maxDate}
        marks={props.period ?? undefined}
        framed={false}
        compact={props.compact}
        onSelect={(d) => props.onChange(`${d}T${HHMM.test(typed) ? typed : time}`)}
      />
      {props.period && (
        <div className="-mt-1 space-y-1 text-xs leading-5 text-sub">
          <p className="flex items-center gap-2">
            <span className="rounded-[4px] px-1 text-[10px] font-bold text-blue ring-1 ring-blue/50">
              시작
            </span>
            <span className="rounded-[4px] px-1 text-[10px] font-bold text-blue ring-1 ring-blue/50">
              종료
            </span>
            약속 기간이에요.
          </p>
          <p>마감은 종료일 전날까지 고를 수 있어요.</p>
        </div>
      )}

      <div className="border-t border-line pt-5">
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm font-bold">마감 시각</span>
            <span className="mt-0.5 block text-xs text-sub">숫자 4자리 (24시간)</span>
          </span>
          <input
            aria-label="마감 시각 직접 입력 (24시간, 예: 18:00)"
            inputMode="numeric"
            placeholder="18:00"
            maxLength={5}
            disabled={!date}
            value={typed}
            aria-invalid={typedInvalid || undefined}
            onChange={(e) => {
              const next = formatTyped(e.target.value);
              setTyped(next);
              if (date && HHMM.test(next)) props.onChange(`${date}T${next}`);
            }}
            className="h-11 w-24 shrink-0 rounded-field border border-line bg-bg px-3 text-center text-base font-bold tabular-nums outline-none focus:border-blue focus:bg-paper aria-invalid:border-danger aria-invalid:text-danger"
          />
        </label>
        {typedInvalid && (
          <p role="alert" className="mt-1.5 text-xs text-danger">
            00:00~23:59 사이로 입력해 주세요.
          </p>
        )}
      </div>

      <Button variant="secondary" onClick={props.onClose}>
        완료
      </Button>
    </div>
  );
}
