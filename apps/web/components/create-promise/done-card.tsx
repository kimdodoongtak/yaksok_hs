"use client";

import { useEffect, useRef, useState } from "react";
import { useHeaderIdentity, type Identity } from "@/components/common/identity";
import { FOCUS_RING } from "@/components/common/ui";
import { JourneyProgress } from "@/components/common/journey";
import type { StartedSettings } from "@/components/create-promise/api";
import {
  formatDailyRange,
  formatDeadline,
  formatDuration,
  timeToMinute,
} from "@/lib/create-promise/format";
import { inviteBaseUrl } from "@/lib/public-url";

// 설정 완료 (Figma 35:379, 04) → 약속행 초대 티켓 모양 (context/hs-skin-plan.md 3단계). 요약 내용·버튼·동작은 zeus 그대로
// 복사가 되면 버튼이 2초 동안 어두운 "복사 완료" 상태가 된다(Figma 04). 복사하지 못하면 링크를 선택하고 알림으로 안내한다

const COPIED_MS = 2000;

function inviteUrlOf(inviteToken: string): string {
  // MEMBER-API-09의 inviteUrl과 같은 기준(lib/public-url.ts)으로 조립한다 — 미리보기 배포는 지금 연 배포 주소(032)
  // NEXT_PUBLIC_ 값은 빌드 때 글자 그대로 바뀌므로 하나씩 적는다
  const base =
    inviteBaseUrl(
      {
        NEXT_PUBLIC_BASE_URL: process.env.NEXT_PUBLIC_BASE_URL,
        VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
      },
      window.location.origin,
    ) ?? window.location.origin;
  return `${base.replace(/\/$/, "")}/p/${encodeURIComponent(inviteToken)}`;
}

export function DoneCard({
  inviteToken,
  settings,
  identity,
  onStartInput,
}: {
  inviteToken: string;
  settings: StartedSettings;
  identity: Identity;
  onStartInput: () => void;
}) {
  useHeaderIdentity(identity);
  const [inviteUrl] = useState(() => inviteUrlOf(inviteToken));
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  function later(fn: () => void) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, COPIED_MS);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setToast(null);
      setCopied(true);
      later(() => setCopied(false));
    } catch {
      // 클립보드 권한이 없으면 직접 복사할 수 있게 선택해 둔다
      inputRef.current?.select();
      setCopied(false);
      setToast("링크를 선택했어요. 길게 눌러 복사해 주세요");
      later(() => setToast(null));
    }
  }

  const { dateRange, dailyTimeRange } = settings;
  return (
    <>
      <div className="mx-auto max-w-card">
        <JourneyProgress stage={1} />
        <h1 className="mt-8 text-[25px] leading-snug">약속이 만들어졌어요</h1>
        <p className="mt-3 text-sm leading-6 text-sub">
          친구들에게 링크를 보내고,
          <br />
          가능한 시간을 함께 골라보세요.
        </p>

        {/* 초대 티켓 (yaksok_hs invitation-ticket): 파란 띠 → 날짜 → 시간 정보 → 도장 → 점선 아래 바코드 */}
        <section
          aria-labelledby="invite-ticket-title"
          className="relative mt-7 overflow-hidden rounded-card border border-line bg-paper shadow-[0_8px_24px_#1f2b4308]"
        >
          <header className="flex items-center justify-between gap-2 bg-blue px-5 py-3.5 text-white">
            <h2 id="invite-ticket-title" className="text-xs font-bold">
              초대 티켓
            </h2>
            <span className="rounded-full bg-paper px-2.5 py-1 text-[10px] font-bold text-blue">
              조율 중
            </span>
          </header>

          <div className="px-5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 pt-6 pb-5">
              <TicketDate label="가능한 시작일" ymd={dateRange.startDate} />
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="mb-2 size-5 text-blue"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M4 12h16m-5-5 5 5-5 5" />
              </svg>
              <TicketDate label="가능한 종료일" ymd={dateRange.endDate} alignEnd />
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-4 tabular-nums">
              <TicketDetail label="약속 시간대">
                {formatDailyRange(
                  timeToMinute(dailyTimeRange.startTime),
                  timeToMinute(dailyTimeRange.endTime),
                )}
              </TicketDetail>
              <TicketDetail label="최소 소요 시간">
                {formatDuration(settings.durationMinutes)}
              </TicketDetail>
              <TicketDetail label="정원">방장 포함 {settings.participantLimit}명</TicketDetail>
              <TicketDetail label="응답 마감">
                {formatDeadline(settings.votingDeadlineAt)}{" "}
                <span className="text-xs text-sub">KST</span>
              </TicketDetail>
            </dl>

            <div className="mt-6 flex items-center justify-between gap-3 pb-5">
              <p className="text-[10px] leading-relaxed text-blue">
                SEE YOU SOON
                <br />
                가능한 시간을 함께 정해요.
              </p>
              <p className="stamp-enter shrink-0 rotate-[-9deg] rounded-[4px] border-[3px] border-double border-blue px-2 py-1.5 text-[11px] font-bold text-blue">
                초대 준비 완료
              </p>
            </div>
          </div>

          <footer
            aria-hidden="true"
            className="relative flex items-center justify-between border-t border-dashed border-line px-5 py-4 text-[9px] tracking-[0.08em] text-sub"
          >
            {/* 티켓 옆 반달 홈 */}
            <span className="absolute -top-2 -left-2 size-4 rounded-full border border-line bg-bg" />
            <span className="absolute -top-2 -right-2 size-4 rounded-full border border-line bg-bg" />
            <span>SEE YOU SOON</span>
            <i className="block h-6 w-[90px] bg-[repeating-linear-gradient(90deg,var(--color-text)_0_1px,transparent_1px_3px,var(--color-text)_3px_5px,transparent_5px_6px)]" />
          </footer>
        </section>

        {/* 초대 링크: 링크 칸 오른쪽 안에 작은 복사 버튼. 복사되면 2초 동안 「복사됨 ✓」 */}
        <div className="mt-7">
          <label htmlFor="invite-url" className="mb-2 block text-sm font-bold">
            초대 링크
          </label>
          <div className="flex h-field items-center gap-2 rounded-field border border-line bg-paper py-1.5 pr-1.5 pl-4 focus-within:border-blue">
            <input
              id="invite-url"
              ref={inputRef}
              readOnly
              value={inviteUrl}
              className="min-w-0 flex-1 bg-transparent text-sm text-sub outline-none"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              onClick={copy}
              aria-label={copied ? "링크를 복사했어요" : "초대 링크 복사"}
              aria-live="polite"
              className={`flex h-full shrink-0 items-center gap-1 rounded-[6px] px-3 text-xs font-bold transition-colors ${FOCUS_RING} ${
                copied
                  ? "bg-text text-white"
                  : "bg-blue-soft text-ink hover:bg-blue hover:text-white"
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {copied ? (
                  <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                ) : (
                  <>
                    <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                    <path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6a1.5 1.5 0 0 0 1.5 1.5H7" />
                  </>
                )}
              </svg>
              {copied ? "복사됨" : "복사"}
            </button>
          </div>
        </div>

        {/* 다음 할 일: 방장도 내 가능 시간을 고른다 */}
        <button
          type="button"
          onClick={onStartInput}
          className={`group mt-8 flex h-14 w-full items-center justify-between rounded-card bg-blue pr-2 pl-5 text-white shadow-[0_8px_20px_rgb(56_84_223/0.28)] transition hover:bg-ink active:translate-y-px ${FOCUS_RING}`}
        >
          <span className="text-[15px] font-bold">내 가능 시간 입력하기</span>
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-[10px] bg-white/15 transition-transform group-hover:translate-x-0.5"
          >
            <svg
              viewBox="0 0 20 20"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 10h12m-4.5-4.5L16 10l-4.5 4.5" />
            </svg>
          </span>
        </button>
      </div>
      <div
        role="status"
        aria-live="polite"
        className={`fixed inset-x-4 bottom-6 mx-auto max-w-md rounded-field bg-text px-4 py-3 text-center text-sm text-white transition-opacity ${
          toast ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        {toast}
      </div>
    </>
  );
}

function TicketDate({ label, ymd, alignEnd }: { label: string; ymd: string; alignEnd?: boolean }) {
  return (
    <div className={alignEnd ? "text-right" : ""}>
      <p className="text-[11px] text-sub">{label}</p>
      <time dateTime={ymd} className="mt-1 block tabular-nums">
        <span className="block text-[10px] text-sub">{ymd.slice(0, 4)}</span>
        <strong className="block text-[26px] leading-tight font-extrabold min-[360px]:text-[30px]">
          {ymd.slice(5, 7)}.{ymd.slice(8, 10)}
        </strong>
      </time>
    </div>
  );
}

function TicketDetail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] text-sub">{label}</dt>
      <dd className="mt-1 text-[15px] font-bold whitespace-nowrap">{children}</dd>
    </div>
  );
}
