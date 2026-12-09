"use client";

import type { Grid, GridDay } from "@/lib/availability/grid";
import { addDays } from "@/lib/create-promise/date-range";
import { dayPage, pageCount, PAGE_DAYS, weekLead } from "@/lib/availability/view";

// 휴대폰 날짜 넘기기 줄 (034, R-39). 약속행 모양: 위에 작은 연도, 가운데 큰 「12월 10일 ~ 13일」, 양옆 회색 ‹ ›
// 「내 시간」·「모두의 시간」이 같은 구간을 쓴다(보드가 구간 번호를 가진다). 첫·마지막 구간에서는 해당 버튼을 흐리게(누를 수 없음)

export const dayText = (day: GridDay) => `${day.label} (${day.weekday})`;

const ymd = (date: string) => ({
  y: Number(date.slice(0, 4)),
  m: Number(date.slice(5, 7)),
  d: Number(date.slice(8, 10)),
});
// 「12월 10일」, 「12월 10일 ~ 13일」, 「12월 30일 ~ 1월 2일」
export function rangeText(first: string, end: string): string {
  const a = ymd(first);
  const b = ymd(end);
  if (first === end) return `${a.m}월 ${a.d}일`;
  return a.m === b.m && a.y === b.y
    ? `${a.m}월 ${a.d}일 ~ ${b.d}일`
    : `${a.m}월 ${a.d}일 ~ ${b.m}월 ${b.d}일`;
}

export function DayNav({
  grid,
  page,
  onChange,
}: {
  grid: Grid;
  page: number;
  onChange: (page: number) => void;
}) {
  const lead = grid.days[0] ? weekLead(grid.days[0].date) : 0;
  const last = pageCount(grid.days.length, PAGE_DAYS, lead) - 1;
  const index = Math.min(Math.max(page, 0), last);
  const range = dayPage(grid.days.length, index, PAGE_DAYS, lead);
  const inFirst = grid.days[range.start];
  if (!inFirst || range.count === 0) return null;
  // 보이는 한 주(일~토) 전체: 약속 밖 날짜 칸까지
  const first = { date: addDays(inFirst.date, -range.before) };
  const end = { date: addDays(first.date, PAGE_DAYS - 1) };
  return (
    <div className="mb-4 flex items-center justify-between gap-2">
      <NavButton label="이전 주" disabled={index === 0} onClick={() => onChange(index - 1)}>
        ‹
      </NavButton>
      <div className="min-w-0 text-center">
        <p className="text-sm text-sub">
          {ymd(first.date).y === ymd(end.date).y
            ? `${ymd(first.date).y}년`
            : `${ymd(first.date).y}년 – ${ymd(end.date).y}년`}
        </p>
        <p
          aria-live="polite"
          data-day-range
          className="mt-0.5 text-xl leading-tight font-extrabold tracking-tight whitespace-nowrap"
        >
          {rangeText(first.date, end.date)}
        </p>
      </div>
      <NavButton label="다음 주" disabled={index === last} onClick={() => onChange(index + 1)}>
        ›
      </NavButton>
    </div>
  );
}

function NavButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-paper text-lg leading-none text-text shadow-[0_1px_3px_rgb(36_48_71/0.06)] disabled:cursor-default disabled:border-transparent disabled:bg-bg disabled:text-sub/40 disabled:shadow-none"
    >
      <span aria-hidden="true">{children}</span>
    </button>
  );
}
