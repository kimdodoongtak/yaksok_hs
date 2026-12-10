import { Fragment, type ReactNode } from "react";
import { addDays } from "@/lib/create-promise/date-range";
import type { Grid, GridDay } from "@/lib/availability/grid";
import { PAGE_DAYS, type DayPage } from "@/lib/availability/view";

// 그리드 틀: 열 = 한국 날짜, 행 = 30분 칸. 이 영역 안에서만 가로 스크롤하고 시각 열은 고정한다
// 터치 동작(touch-action)은 기본값 그대로 두어 페이지·그리드 스크롤을 막지 않는다. 휴대폰 선택 모드(selecting, 033)일 때만
// 칸 영역을 touch-action: none으로 바꿔 손가락으로 끌어 고르게 한다 — 날짜 머리글·시각 열은 그대로 스크롤된다
// 029: 행 30px, 시각 열 60px, 날짜 머리 64px(오늘 연한 파랑). 열 폭은 두 그리드를 나란히 두는 넓은 화면(lg)에서 52px
// 034 휴대폰(page가 있을 때): 7일 구간만 그리고 7일이 그리드 폭에 딱 맞게(가로 스크롤 없음), 시각 열 48px, 날짜 머리 두 줄.
//   마지막 구간이 7일보다 짧으면 빈 열로 채워 칸 폭을 구간마다 같게 한다(약속이 7일 이하면 그 날 수로 채운다).
//   rows로 묶은 칸(1시간·2시간) 행을 받는다

// 행 하나: 왼쪽 시각 글자(null이면 없음), 위쪽 진한 선(정시·묶음 시작)
export type FrameRow = { key: number; label: string | null; line: boolean };

export function GridFrame({
  grid,
  label,
  today,
  selecting = false,
  page,
  rows,
  rowClass = "h-slot",
  renderHeader,
  renderCell,
}: {
  grid: Grid;
  label: string;
  selecting?: boolean;
  today: string | null; // 한국 날짜(서버 시각 기준). 그 열 머리를 강조한다
  page?: DayPage; // 휴대폰 날짜 구간(034). 없으면 모든 날짜
  rows?: FrameRow[]; // 없으면 30분 칸(정시만 시각 표시)
  rowClass?: string; // 행 높이
  renderHeader: (day: GridDay, index: number) => ReactNode; // index = 전체 날짜 위치
  renderCell: (day: number, row: number) => ReactNode; // day = 전체 날짜 위치, row = rows 위치
}) {
  const fit = page !== undefined;
  const start = page?.start ?? 0;
  const days = grid.days.slice(start, start + (page?.count ?? grid.days.length));
  const columns = fit ? PAGE_DAYS : days.length;
  // 약속 밖 날짜 칸: 첫 주 앞(before)과 마지막 주 뒤. 날짜는 이웃한 약속 날짜에서 센다
  const before = page?.before ?? 0;
  const outside = (offset: number) => (days.length > 0 ? addDays(days[0].date, offset) : "");
  const fillers = Array.from({ length: Math.max(0, columns - days.length) }, (_, i) =>
    i < before ? outside(i - before) : outside(days.length + i - before),
  );
  const lead = fillers.slice(0, before);
  const tail = fillers.slice(before);
  const frameRows =
    rows ??
    grid.rows.map((row) => ({
      key: row.minute,
      label: row.isHour ? row.label : null,
      line: row.isHour,
    }));

  return (
    <div
      role="group"
      aria-label={label}
      data-selecting={selecting || undefined}
      data-fit={fit || undefined}
      className={`group w-full rounded-field select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] ${
        fit ? "overflow-hidden" : "overflow-x-auto overscroll-x-contain"
      } ${selecting ? "ring-2 ring-blue/30" : ""}`}
    >
      <div
        className={`grid ${fit ? "w-full [--time-col:2.25rem] sm:[--time-col:2.75rem]" : "min-w-max [--day-col:7.5rem] lg:[--day-col:3.25rem]"}`}
        style={{
          // 시각 열: 폰 36px, 넓은 화면 44px — 화면 배율을 줄여 글자가 상대적으로 커져도 칸과 겹치지 않게 여유를 둔다
          gridTemplateColumns: fit
            ? `var(--time-col) repeat(${columns}, minmax(0, 1fr))`
            : `3.75rem repeat(${columns}, minmax(var(--day-col), 1fr))`,
        }}
      >
        <div className="sticky left-0 z-20 bg-paper" />
        {lead.map((date) => (
          <OutsideHeader key={date} date={date} />
        ))}
        {days.map((day, i) => (
          <div
            key={day.date}
            data-today={day.date === today || undefined}
            className="group/day flex h-15 items-stretch bg-paper pb-1"
          >
            {renderHeader(day, start + i)}
          </div>
        ))}
        {tail.map((date) => (
          <OutsideHeader key={date} date={date} />
        ))}
        {frameRows.map((row, r) => (
          <Fragment key={row.key}>
            <div
              className={`sticky left-0 z-10 flex ${rowClass} items-start justify-start bg-paper pt-1 text-xs leading-none whitespace-nowrap text-sub tabular-nums`}
            >
              {row.label && <span>{row.label}</span>}
            </div>
            {lead.map((date) => (
              <OutsideCell key={date} rowClass={rowClass} />
            ))}
            {days.map((day, i) => (
              <div key={day.date} className={`${rowClass} ${selecting ? "touch-none" : ""}`}>
                {renderCell(start + i, r)}
              </div>
            ))}
            {tail.map((date) => (
              <OutsideCell key={date} rowClass={rowClass} />
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// 약속 밖 날짜(휴대폰 주 보기의 앞·뒤 빈칸): 날짜만 흐리게. 화면 낭독기에는 숨긴다
function OutsideHeader({ date }: { date: string }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-15 flex-col items-center justify-center gap-0.5 bg-paper pb-1 leading-none"
    >
      <span className="text-[13px] text-sub">
        {WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}
      </span>
      <span className="flex size-8 items-center justify-center text-lg font-medium text-text tabular-nums">
        {Number(date.slice(8, 10))}
      </span>
    </div>
  );
}

function OutsideCell({ rowClass }: { rowClass: string }) {
  return (
    <div aria-hidden="true" className={`${rowClass} p-[3px]`}>
      <div className="h-full rounded-[9px] bg-muted/70" />
    </div>
  );
}

// 약속행 날짜 머리글: 위에 작은 요일, 아래 큰 날짜 숫자. 오늘은 연한 파랑 동그라미.
// 휴대폰은 날짜 넘기기 줄, 넓은 화면은 달이 바뀌는 열(1일)과 첫 열에만 「12월」을 붙인다
export function DayHeaderText({ day, first = false }: { day: GridDay; first?: boolean }) {
  const date = Number(day.date.slice(8, 10));
  const month = first || date === 1 ? `${Number(day.date.slice(5, 7))}월 ` : "";
  return (
    <span className="flex h-full w-full flex-col items-center justify-center gap-0.5 leading-none">
      <span className="text-[13px] text-sub group-data-today/day:text-blue">
        <span className="group-data-fit:hidden">{month}</span>
        {day.weekday}
      </span>
      <span className="flex size-8 items-center justify-center rounded-full text-lg font-medium text-text tabular-nums group-data-today/day:bg-blue-soft group-data-today/day:font-bold group-data-today/day:text-blue">
        {date}
      </span>
    </span>
  );
}
