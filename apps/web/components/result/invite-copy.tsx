"use client";

import { useEffect, useRef, useState } from "react";
import { FOCUS_RING } from "@/components/common/ui";
import { inviteUrl } from "@/lib/result/format";

// 사이드바(좁은 화면은 ☰ 서랍) 안 「초대 링크 복사」 버튼 (약속행).
// 모집 중에 친구를 더 부르려고 시간표를 떠나지 않고 복사할 수 있게 한다.
// 클립보드를 못 쓰는 환경(권한·비보안)에서는 링크를 입력란에 보여 주고 선택해 직접 복사하게 한다
export function InviteCopy({ inviteToken }: { inviteToken: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const url = () => inviteUrl(window.location.origin, inviteToken);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(url());
      setState("copied");
      timer.current = setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("manual");
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }

  const copied = state === "copied";
  return (
    <div>
      <button
        type="button"
        onClick={() => void copy()}
        className={`flex h-12 w-full items-center justify-center gap-2 rounded-card text-sm font-bold shadow-card transition-colors ${FOCUS_RING} ${
          copied ? "bg-text text-white" : "bg-paper text-blue hover:bg-blue-soft"
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="size-4"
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
        {copied ? "복사했어요" : "초대 링크 복사"}
      </button>
      {state === "manual" && (
        <div className="mt-2 rounded-field border border-line bg-paper p-3">
          <p className="text-xs text-sub">자동으로 복사하지 못했어요. 링크를 눌러 복사해 주세요.</p>
          <input
            ref={inputRef}
            readOnly
            value={url()}
            aria-label="초대 링크"
            onFocus={(e) => e.currentTarget.select()}
            className="mt-2 h-10 w-full rounded-[8px] bg-faint px-3 text-xs text-ink outline-none"
          />
        </div>
      )}
    </div>
  );
}
