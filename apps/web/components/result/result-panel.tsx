"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { FOCUS_RING, Notice } from "@/components/common/ui";
import type { AvailabilityResponse } from "@/components/availability/snapshot";
import { parseSlotList } from "@/lib/availability/sync";
import {
  durationText,
  formatSeoulRange,
  inviteUrl,
  isAvailableThroughout,
} from "@/lib/result/format";
import type { Confirmation } from "@/lib/result/view";
import { callApi } from "@/components/create-promise/api";
import { promisePath } from "./api-types";

// 결과 화면 (STATE-API-01 currentConfirmation). 확정 일정(한국 시간)·공통 가능 인원·초대 링크 복사(수동 공유)
// 인원은 현재 응답 기준으로 다시 계산한 값이다(RESULT-13-02). 2명 미만이어도 확정은 유지되고 방장에게만 알린다
// 약속행 확정 티켓 (context/hs-skin-plan.md 7단계): 흰 본문(제목·기차 창밖·출발/도착·날짜) + 파란 절취 조각(탑승객 명단·바코드).
// 처음 보면 파란 조각이 지그재그 절취선을 따라 찢어져 살짝 기울어진다. 내용·동작은 zeus 그대로
export function ResultPanel({
  promiseId,
  confirmation,
  showHostWarning,
  inviteToken,
}: {
  promiseId: string;
  confirmation: Confirmation;
  showHostWarning: boolean;
  inviteToken: string;
}) {
  const { date, time } = formatSeoulRange(confirmation.startAt, confirmation.endAt);
  const [departs, arrives] = time.split(" – ");
  const names = useConfirmedNames(promiseId, confirmation);
  const count = confirmation.availableParticipantCount;
  return (
    // 기울어진 절취 조각이 폰 화면 오른쪽 끝을 넘으므로 화면 폭(본문 여백 포함)에서 가로만 자른다. 가로 스크롤 방지
    <div className="-mx-4 overflow-x-clip px-4 sm:-mx-6 sm:px-6">
      <section className="mx-auto max-w-card">
        <div className="pb-10">
          {/* 흰 본문 */}
          <div className="drop-shadow-[0_6px_16px_rgb(31_43_67/0.10)]">
            <article className="ticket-body relative rounded-t-[22px] bg-paper pb-6">
              <div className="relative px-6 pt-6">
                {/* 「확정」 도장: 제목 오른쪽 빈자리에 비스듬히 */}
                <span className="stamp-arrive pointer-events-none absolute top-12 right-5 size-[76px] text-blue">
                  <ConfirmedStamp />
                </span>
                <p className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.14em] text-blue">
                  <TrainIcon className="size-4" />
                  YAKSOK LINE
                </p>
                <h1 className="mt-4 text-[19px] leading-tight font-bold text-text">
                  우리 이때{" "}
                  <span className="mt-0.5 block text-[40px] leading-none font-black tracking-tight text-blue">
                    만나요!
                  </span>
                </h1>
                <div className="mt-4 flex flex-wrap gap-1.5 text-xs font-bold">
                  <span className="rounded-md bg-blue-soft px-2.5 py-1.5 text-ink">
                    약속 시간이 확정됐어요
                  </span>
                  <span className="rounded-md bg-ink px-2.5 py-1.5 text-white">{count}명 탑승</span>
                </div>
              </div>

              {/* 기차 창밖 사진 */}
              <div className="relative mt-5 h-[140px] min-[360px]:h-[160px]">
                <Image
                  src="/images/ticket-train.png"
                  alt=""
                  fill
                  priority
                  sizes="(max-width: 480px) 100vw, 480px"
                  className="object-cover"
                />
                {/* 날짜는 확정에서 가장 중요한 정보라 사진 위에 흰 글씨로 크게. 아래쪽을 어둡게 깔아 잘 읽히게 */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-[linear-gradient(0deg,#10203799,#1020372e_45%,transparent_75%)]"
                />
                <div className="absolute bottom-4 left-6 text-white [text-shadow:0_1px_6px_#10203766]">
                  <p className="text-[11px] font-bold tracking-[0.14em] text-white/85">DATE</p>
                  <p className="mt-0.5 text-[26px] leading-tight font-extrabold tracking-tight tabular-nums">
                    {date}
                  </p>
                </div>
              </div>

              <div className="relative px-6 pt-5">
                {/* 출발 → 도착 */}
                <div className="flex items-end gap-3 pb-1">
                  <div>
                    <p className="text-[11px] text-sub">출발</p>
                    <p className="font-ticket text-[30px] leading-none font-bold tracking-[-0.04em] text-blue">
                      {departs}
                    </p>
                  </div>
                  {/* 가운데: 점선 위 기차 + 소요 시간 */}
                  <div className="flex flex-1 flex-col items-center gap-1 pb-0.5">
                    <div
                      aria-hidden="true"
                      className="flex w-full items-center gap-1.5 text-blue-line"
                    >
                      <span className="h-px flex-1 border-t border-dashed border-current" />
                      <TrainIcon className="size-4 text-blue" />
                      <span className="h-px flex-1 border-t border-dashed border-current" />
                    </div>
                    <p className="text-[11px] font-bold text-sub">
                      {durationText(confirmation.startAt, confirmation.endAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-sub">도착</p>
                    <p className="font-ticket text-[30px] leading-none font-bold tracking-[-0.04em] text-blue">
                      {arrives}
                    </p>
                  </div>
                </div>
                <p className="sr-only">{time}</p>
              </div>
            </article>
          </div>

          {/* 파란 절취 조각: 처음 보면 절취선을 따라 찢어져 살짝 기울어진다 */}
          <div className="ticket-tear -mt-[6px] drop-shadow-[0_6px_14px_rgb(31_43_67/0.16)]">
            <div className="ticket-stub flex gap-4 rounded-b-[22px] bg-blue px-6 pt-6 pb-5 text-white">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold tracking-[0.14em] text-white/70">PASSENGERS</p>
                <p className="mt-1 text-sm font-bold">함께 가능한 사람 {count}명</p>
                {names && names.length > 0 && (
                  <ul aria-label="함께 가는 사람" className="mt-2.5 flex flex-wrap gap-1.5">
                    {names.map((name, index) => (
                      <li
                        key={`${name}-${index}`}
                        className="max-w-full truncate rounded-full bg-white/16 px-2.5 py-1 text-xs font-bold"
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div
                aria-hidden="true"
                className="flex w-[92px] shrink-0 flex-col items-end justify-between gap-3 border-l border-dashed border-white/40 pl-4"
              >
                <TicketBarcode />
                <span className="text-right text-[9px] leading-normal font-bold tracking-[0.06em] text-white/75">
                  HAVE A NICE
                  <br />
                  MEETING!
                </span>
              </div>
            </div>
          </div>
        </div>

        {showHostWarning && (
          <Notice tone="attention" role="alert" className="mt-4">
            <p className="font-medium">지금 참석 가능한 사람이 2명 미만이에요</p>
            <p className="mt-1">
              현재 응답 기준으로 다시 센 인원이에요. 확정한 일정은 그대로 유지돼요.
            </p>
          </Notice>
        )}

        <ShareLink inviteToken={inviteToken} />
      </section>
    </div>
  );
}

// 확정 시간 내내 가능한 사람 닉네임 (가능 시간 응답에서 고른다). 못 불러오면 null → 명단 없이 인원만 보인다
function useConfirmedNames(promiseId: string, confirmation: Confirmation): string[] | null {
  const [names, setNames] = useState<string[] | null>(null);
  const { startAt, endAt } = confirmation;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await callApi<AvailabilityResponse>(promisePath(promiseId, "/availability"));
      if (cancelled || !result.ok) return;
      setNames(
        result.data.participants
          .filter((person) =>
            isAvailableThroughout(
              { submitted: true, slots: parseSlotList(person.availableSlots) },
              startAt,
              endAt,
            ),
          )
          .map((person) => person.nickname),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [promiseId, startAt, endAt]);
  return names;
}

function TrainIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="4.5" y="2.5" width="11" height="11.5" rx="3" />
      <path d="M4.5 9h11M7.5 17.5 6 14M12.5 17.5 14 14" />
      <circle cx="7.6" cy="11.5" r=".4" fill="currentColor" />
      <circle cx="12.4" cy="11.5" r=".4" fill="currentColor" />
    </svg>
  );
}

// 장식용 바코드 (yaksok_hs ticket-art). 토큰·개인정보를 담지 않는다
function TicketBarcode() {
  const bars = [
    2, 1, 3, 1, 1, 2, 4, 1, 2, 1, 3, 2, 1, 1, 4, 2, 1, 3, 1, 2, 2, 1, 4, 1, 3, 1, 2, 1, 1, 3, 2, 4,
    1, 2, 1, 3, 1, 2, 4, 1, 2, 1, 3, 2, 1, 4, 1, 2,
  ];
  let x = 0;
  return (
    <svg
      viewBox="0 0 155 26"
      preserveAspectRatio="none"
      className="h-7 w-full text-white"
      focusable="false"
    >
      {bars.map((width, index) => {
        const left = x;
        x += width + 1.2;
        return <rect key={index} x={left} y="0" width={width} height="26" fill="currentColor" />;
      })}
    </svg>
  );
}

// 장식용 「확정」 도장 (yaksok_hs ticket-art). 확정 여부는 상태 조회 결과로만 정한다
function ConfirmedStamp() {
  return (
    <svg viewBox="0 0 132 132" aria-hidden="true" focusable="false" className="block size-full">
      <g fill="none" stroke="currentColor">
        <circle cx="66" cy="66" r="59" strokeWidth="2.7" />
        <circle cx="66" cy="66" r="55" strokeWidth="1.15" />
        <circle cx="66" cy="66" r="60.7" strokeWidth=".55" strokeDasharray="31 1.8 8 2.2 49 1.2" />
      </g>
      <g fill="currentColor" textAnchor="middle" fontWeight="700">
        <text x="66" y="43" fontSize="7" letterSpacing="1.7">
          YAKSOK LINE
        </text>
        <text x="66" y="80" fontSize="29">
          확정
        </text>
        <text x="66" y="97" fontSize="7" letterSpacing="1">
          CONFIRMED
        </text>
      </g>
    </svg>
  );
}

function ShareLink({ inviteToken }: { inviteToken: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  // 이 화면은 브라우저에서 상태 조회를 받은 뒤에만 그려진다(서버 렌더링 없음)
  const url =
    typeof window === "undefined"
      ? `/p/${encodeURIComponent(inviteToken)}`
      : inviteUrl(window.location.origin, inviteToken);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      // 권한·비보안 환경: 입력란을 선택해 직접 복사하게 한다
      setState("manual");
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }

  const copied = state === "copied";
  return (
    <div className="mt-7">
      <p className="text-sm font-bold">초대 링크로 결과 공유하기</p>
      <p className="mt-1.5 text-sm leading-6 text-sub">링크를 복사해 단톡방에 공유해 보세요</p>
      <div className="mt-3 flex h-field items-center gap-2 rounded-field border border-line bg-paper py-1.5 pr-1.5 pl-4 focus-within:border-blue">
        <input
          ref={inputRef}
          readOnly
          value={url}
          aria-label="초대 링크"
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 bg-transparent text-sm text-sub outline-none"
        />
        <button
          type="button"
          onClick={() => void copy()}
          className={`flex h-full shrink-0 items-center gap-1 rounded-[6px] px-3 text-xs font-bold transition-colors ${FOCUS_RING} ${
            copied ? "bg-text text-white" : "bg-blue-soft text-ink hover:bg-blue hover:text-white"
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
          {copied ? "복사했어요" : "링크 복사"}
        </button>
      </div>
      <p aria-live="polite" className="mt-2 text-sm text-sub empty:hidden">
        {state === "copied"
          ? "초대 링크를 복사했어요."
          : state === "manual"
            ? "자동으로 복사하지 못했어요. 링크를 길게 눌러 복사해 주세요."
            : ""}
      </p>
    </div>
  );
}
