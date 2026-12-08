import type { ReactNode } from "react";
import { formatDuration } from "@/lib/create-promise/format";
import type { PromiseSettings } from "@/lib/manage/settings-form";

// 약속행 사이드바 「약속 일정」 카드: 파란 띠(상태) → 큰 날짜 범위 → 설정 네 줄 → (방장) 메뉴 버튼
// 값은 상태 조회(STATE-API-01)의 settings 그대로다. 마감은 "+09:00" 한국 시간 문자열이라 글자를 그대로 잘라 쓴다
function md(ymd: string): string {
  return `${ymd.slice(5, 7)}.${ymd.slice(8, 10)}`;
}

function deadlineLabel(value: string): string {
  return `${Number(value.slice(5, 7))}월 ${Number(value.slice(8, 10))}일 ${value.slice(11, 16)}`;
}

export function ScheduleCard({
  settings,
  statusLabel,
  children,
}: {
  settings: PromiseSettings;
  statusLabel: string;
  children?: ReactNode; // 방장 메뉴(방장에게만)
}) {
  const { dateRange, dailyTimeRange } = settings;
  return (
    <section
      aria-label="약속 일정"
      className="overflow-hidden rounded-2xl bg-paper shadow-[0_2px_10px_rgb(31_43_67/0.05)]"
    >
      <div className="flex items-center justify-between gap-2 bg-blue px-5 py-3.5 text-white">
        <h2 className="text-base font-bold">약속 일정</h2>
        <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold">
          {statusLabel}
        </span>
      </div>
      <div className="px-5 pt-5 pb-5">
        <p className="text-[26px] leading-tight font-extrabold whitespace-nowrap tabular-nums">
          {dateRange.startDate === dateRange.endDate
            ? md(dateRange.startDate)
            : `${md(dateRange.startDate)} – ${md(dateRange.endDate)}`}
        </p>
        <dl className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
          <Row label="최소 소요 시간">{formatDuration(settings.durationMinutes)}</Row>
          <Row label="약속 시간대">
            {dailyTimeRange.startTime} – {dailyTimeRange.endTime}
          </Row>
          <Row label="응답 마감">{deadlineLabel(settings.votingDeadlineAt)}</Row>
          <Row label="정원">{settings.participantLimit}명</Row>
        </dl>
        {children && <div className="mt-5">{children}</div>}
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 whitespace-nowrap text-sub">{label}</dt>
      <dd className="text-right font-bold tabular-nums">{children}</dd>
    </div>
  );
}
