"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { FOCUS_RING, Notice } from "@/components/common/ui";
import { formatSeoulRange, inviteUrl } from "@/lib/result/format";
import type { Confirmation } from "@/lib/result/view";

// 결과 화면 (STATE-API-01 currentConfirmation). 확정 일정(한국 시간)·공통 가능 인원·초대 링크 복사(수동 공유)
// 인원은 현재 응답 기준으로 다시 계산한 값이다(RESULT-13-02). 2명 미만이어도 확정은 유지되고 방장에게만 알린다
// 약속행 확정 티켓 모양 (context/hs-skin-plan.md 7단계): 기차 창밖 표지 → 날짜·시간 → 「확정」 도장 → 바코드. 내용·동작은 zeus 그대로
export function ResultPanel({
  confirmation,
  showHostWarning,
  inviteToken,
}: {
  confirmation: Confirmation;
  showHostWarning: boolean;
  inviteToken: string;
}) {
  const { date, time } = formatSeoulRange(confirmation.startAt, confirmation.endAt);
  return (
    <section className="mx-auto max-w-card">
      <article className="relative overflow-hidden rounded-card border border-line bg-paper shadow-[0_8px_24px_#1f2b4308]">
        {/* 표지: 사진 + 글자 잘 보이게 어둡게 깐 막 */}
        <div className="relative h-[170px] bg-blue-soft min-[360px]:h-[190px]">
          <Image
            src="/images/ticket-train.png"
            alt=""
            fill
            priority
            sizes="(max-width: 480px) 100vw, 480px"
            className="object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(90deg,#10203738,transparent_75%),linear-gradient(0deg,#15243585,transparent_70%)]"
          />
          <span
            aria-hidden="true"
            className="absolute top-[18px] left-5 text-[9px] font-bold tracking-[0.12em] text-white [text-shadow:0_1px_4px_#10203755]"
          >
            YAKSOK
          </span>
          <div className="absolute bottom-5 left-5 text-white [text-shadow:0_1px_6px_#10203755]">
            <h1 className="text-[27px] leading-snug">우리 이때 만나요!</h1>
            <p className="mt-1 text-sm">약속 시간이 확정됐어요.</p>
          </div>
        </div>

        <div className="px-[22px] pt-6 pb-5">
          <p className="mb-6 text-[9px] font-bold tracking-[0.12em] text-blue">
            BOARDING PASS · 약속행
          </p>
          <p className="text-[11px] text-sub">날짜</p>
          <p className="mt-1.5 mb-5 text-base font-bold tabular-nums">{date}</p>
          <p className="text-[11px] text-sub">시간</p>
          <p className="mt-1.5 text-[24px] leading-snug font-extrabold whitespace-nowrap text-blue tabular-nums min-[360px]:text-[28px]">
            {time}
          </p>
          <p className="mt-4 text-sm text-sub">
            한국 시간 기준 · 함께 가능한 사람{" "}
            <span className="font-bold text-text">{confirmation.availableParticipantCount}명</span>
          </p>
        </div>

        <div
          aria-hidden="true"
          className="relative flex items-center justify-between gap-3 border-t border-dashed border-line px-[22px] pt-4 pb-5 text-ink"
        >
          <span className="absolute -top-2 -left-2 size-4 rounded-full border border-line bg-bg" />
          <span className="absolute -top-2 -right-2 size-4 rounded-full border border-line bg-bg" />
          <TicketBarcode />
          <span className="text-right text-[8px] leading-normal tracking-[0.06em] text-sub">
            MEETING
            <br />
            TICKET
          </span>
        </div>

        {/* 「확정」 도장: 표지 아래 오른쪽에 비스듬히 */}
        <span className="stamp-arrive pointer-events-none absolute top-[178px] right-3.5 size-[58px] text-blue min-[360px]:top-[200px] min-[360px]:size-[66px]">
          <ConfirmedStamp />
        </span>
      </article>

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
      className="h-6 w-[135px]"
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
      <p className="mt-1.5 text-sm leading-6 text-sub">
        링크를 복사해 카카오톡 채팅방에 붙여 넣으면
        <br className="hidden min-[360px]:inline" /> 참여자가 이 결과를 볼 수 있어요.
      </p>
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
