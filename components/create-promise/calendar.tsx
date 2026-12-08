"use client";

import { useState } from "react";
import { IconButton } from "@/components/common/ui";
import {
  isSelectableDate,
  maxSelectableDate,
  monthGrid,
  type DateRange,
} from "@/lib/create-promise/date-range";

// 월 달력 (Figma Calendar 7:74). 첫 클릭 시작일, 두 번째 클릭 종료일
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function monthOf(ymd: string): { year: number; month: number } {
  return { year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) };
}

function shift(ym: { year: number; month: number }, delta: number) {
  const index = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function key(ym: { year: number; month: number }): number {
  return ym.year * 12 + ym.month;
}

export function Calendar(props: {
  today: string;
  range: DateRange;
  onSelect: (date: string) => void;
  invalid?: boolean;
  // 이 날짜 뒤는 고를 수 없다(투표 마감 선택: 마지막 날 전날까지). 없으면 기존 범위(오늘~3개월)만 쓴다
  maxDate?: string;
  // 이 날짜 앞은 고를 수 없다(설정 변경: 지금 마감보다 이르게 못 바꿈). 없으면 오늘부터
  minDate?: string;
  // 약속 기간 표시(투표 마감 선택용): 시작일·종료일에 작은 글씨, 그 사이 날짜에 점
  marks?: { start: string; end: string };
  // false면 바깥 테두리·여백 없이 그린다(이미 흰 카드 안에 있을 때 상자가 겹치지 않게)
  framed?: boolean;
  // true면 월 제목을 작게(사이드바처럼 좁은 곳)
  compact?: boolean;
}) {
  const { today, range, maxDate, minDate, marks } = props;
  const first = monthOf(today);
  const limit = maxDate && maxDate < maxSelectableDate(today) ? maxDate : maxSelectableDate(today);
  const last = monthOf(limit);
  const [view, setView] = useState(() => (range.start ? monthOf(range.start) : first));
  const cells = monthGrid(view.year, view.month);

  function state(date: string) {
    const { start, end } = range;
    const isEdge = date === start || date === end;
    const inRange = start !== null && end !== null && date > start && date < end;
    return { isEdge, inRange };
  }

  return (
    <div
      className={
        props.framed === false
          ? `rounded-card ${props.invalid ? "ring-1 ring-danger ring-offset-4" : ""}`
          : `rounded-card border bg-paper p-2 sm:p-3 ${props.invalid ? "border-danger" : "border-line"}`
      }
    >
      {/* Figma MonthCalendar: ‹ 옆에 월 제목, › 는 오른쪽 */}
      <div className="mb-2 flex items-center gap-2">
        <IconButton
          aria-label="이전 달"
          disabled={key(view) <= key(first)}
          onClick={() => setView(shift(view, -1))}
        >
          ‹
        </IconButton>
        <p
          className={`flex-1 text-center font-bold whitespace-nowrap ${props.compact ? "text-base" : "text-lg min-[360px]:text-xl"}`}
          aria-live="polite"
        >
          {view.year}년 {view.month}월
        </p>
        <IconButton
          aria-label="다음 달"
          disabled={key(view) >= key(last)}
          onClick={() => setView(shift(view, 1))}
        >
          ›
        </IconButton>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((d) => (
          <span key={d} className="py-1 text-xs text-sub">
            {d}
          </span>
        ))}
        {cells.map((date, i) => {
          if (!date) return <span key={`blank-${i}`} className="h-icon rounded-field bg-faint" />;
          const selectable =
            isSelectableDate(date, today) &&
            (!maxDate || date <= maxDate) &&
            (!minDate || date >= minDate);
          const { isEdge, inRange } = state(date);
          // Figma DayCell: 선택 #4063d8, 범위 #e6edff, 오늘 파란 테두리, 고를 수 없는 날짜 #f8f9fc 상자
          const tone = isEdge
            ? "bg-blue text-white"
            : inRange
              ? "bg-blue-soft text-ink"
              : selectable
                ? "hover:bg-faint"
                : "bg-faint text-sub/50";
          const mark =
            marks && date === marks.start ? "시작" : marks && date === marks.end ? "종료" : null;
          const inPromise = !!marks && date > marks.start && date < marks.end;
          return (
            <button
              key={date}
              type="button"
              disabled={!selectable}
              onClick={() => props.onSelect(date)}
              aria-pressed={isEdge || inRange}
              aria-label={`${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일${date === today ? " 오늘" : ""}${mark ? ` 약속 ${mark}일` : ""}`}
              className={`relative h-icon rounded-field text-sm disabled:cursor-not-allowed ${tone} ${date === today && !isEdge ? "ring-1 ring-inset ring-blue" : ""} ${mark && !isEdge ? "ring-1 ring-inset ring-blue/50" : ""}`}
            >
              <span className={mark ? "relative -top-1.5" : ""}>{Number(date.slice(8, 10))}</span>
              {mark && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-1 text-[9px] leading-none font-bold ${isEdge ? "text-white" : "text-blue"}`}
                >
                  {mark}
                </span>
              )}
              {inPromise && (
                <span
                  aria-hidden="true"
                  className={`absolute bottom-1.5 left-1/2 size-1 -translate-x-1/2 rounded-full ${isEdge ? "bg-white" : "bg-blue/60"}`}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
