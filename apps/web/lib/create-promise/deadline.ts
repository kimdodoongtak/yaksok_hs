import { seoulMidnight } from "@/lib/time/seoul";
import { addDays, type DateRange } from "@/lib/create-promise/date-range";

// 투표 마감 기본값 (TIME-13-02, DECISION_CONFLICTS R-16). 약속행: 기본 시각을 23:59 → 18:00(오후 6시)으로 바꿈
// 입력값은 한국 시간 벽시계 "YYYY-MM-DDTHH:mm"(datetime-local 형식)로 다루고 보낼 때 +09:00을 붙인다

const DEFAULT_HOUR = 18;
const DEFAULT_TIME = `T${DEFAULT_HOUR}:00`;

// 그 날짜 18:00(한국 시간) 시점
function seoulAtDefault(ymd: string): Date {
  return new Date(seoulMidnight(ymd).getTime() + DEFAULT_HOUR * 60 * 60 * 1000);
}

// 시작일 전날 18:00. 이미 지났으면 종료일 전날 18:00. 둘 다 지났으면 null
export function defaultDeadline(range: DateRange, now: Date): string | null {
  if (range.start === null || range.end === null) return null;
  for (const base of [range.start, range.end]) {
    const day = addDays(base, -1);
    if (seoulAtDefault(day).getTime() > now.getTime()) return `${day}${DEFAULT_TIME}`;
  }
  return null;
}

// 방장이 직접 수정했으면 그 값을 유지하고, 아니면 날짜 범위에 맞춰 다시 계산한다
export function resolveDeadline(args: {
  range: DateRange;
  now: Date;
  current: string | null;
  touched: boolean;
}): string | null {
  if (args.touched) return args.current;
  return defaultDeadline(args.range, args.now);
}

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// API 전송 형식. 예: 2026-10-31T23:59 → 2026-10-31T23:59:00+09:00
export function toDeadlinePayload(local: string): string | null {
  return LOCAL.test(local) ? `${local}:00+09:00` : null;
}
