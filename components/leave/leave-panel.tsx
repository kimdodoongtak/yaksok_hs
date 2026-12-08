"use client";

import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/common/modal";
import { Button, FOCUS_RING, PANEL } from "@/components/common/ui";
import { callApi } from "@/components/create-promise/api";
import {
  leaveConfirm,
  leftNotice,
  LOGGED_OUT_NOTICE,
  LOGOUT_ALL_CONFIRM,
  type LeaveConfirm,
  type LeaveSituation,
} from "@/lib/leave/confirm";
import { classifyLeaveFailure, classifyLogoutFailure } from "@/lib/leave/failure";

// 약속 나가기(STATE-API-08)·로그아웃(MEMBER-API-07) (028)
// - 성공과 "이미 나갔다/이미 로그아웃됐다"는 응답(lib/leave/failure.ts)은 onExit — 상위가 이 약속의 저장값을 지우고 링크를 다시 조회한다
// - 쿠키는 서버가 Max-Age=0으로 지운다
// - 나가기는 다시 참여할 수 없고, 로그아웃은 다시 로그인할 수 있다. 문구로 구분한다

function participantsMePath(promiseId: string): string {
  return `/api/v1/promises/${encodeURIComponent(promiseId)}/participants/me`;
}

type LeaveResponse = { promiseStatus?: string; result?: string };

// 나가기 버튼 + 확인 창. 문구는 열 때 resolveSituation으로 정한다(방장은 명단을 새로 조회해 승계 대상을 고른다)
export function LeaveControl({
  promiseId,
  resolveSituation,
  onLeft,
  onRelink,
  buttonLabel = "약속 나가기",
  look = "button",
  hint,
}: {
  promiseId: string;
  resolveSituation: () => Promise<LeaveSituation>;
  // promiseCancelled: 혼자인 방장의 나가기가 약속 취소로 끝났다
  onLeft: (promiseCancelled: boolean) => void;
  onRelink: () => void;
  buttonLabel?: string;
  // quiet: 약속행 설정 화면 맨 아래용 — 안내 한 줄 + 연한 빨간 테두리 알약 버튼. 기본(button)은 zeus 그대로
  // text: 약속행 사이드바의 작은 빨간 글자 버튼
  look?: "button" | "quiet" | "text";
  hint?: string;
}) {
  const [confirm, setConfirm] = useState<LeaveConfirm | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    if (preparing) return;
    setPreparing(true);
    setError(null);
    const situation = await resolveSituation();
    setPreparing(false);
    setConfirm(leaveConfirm(situation));
  }

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await callApi<LeaveResponse>(participantsMePath(promiseId), {
      method: "DELETE",
    });
    if (result.ok) {
      onLeft(result.data.promiseStatus === "cancelled");
      return;
    }
    const action = classifyLeaveFailure(result);
    if (action.kind === "done") {
      onLeft(result.code === "PROMISE_CANCELLED");
      return;
    }
    setBusy(false);
    if (action.kind === "retry") {
      setError(action.message);
      return;
    }
    onRelink();
  }

  // 확인 창(029 공통 모달)은 버튼 위에 열린다. 요청 중에는 닫기·버튼을 막는다
  return (
    <>
      {look === "text" ? (
        <button
          type="button"
          className={`${TEXT_BUTTON} !text-danger`}
          disabled={preparing || busy}
          onClick={() => void open()}
        >
          {preparing ? "확인하는 중…" : buttonLabel}
        </button>
      ) : look === "quiet" ? (
        <div className="flex flex-col items-center gap-2.5 text-center">
          {hint && <p className="text-xs leading-5 text-sub">{hint}</p>}
          <button
            type="button"
            disabled={preparing || busy}
            onClick={() => void open()}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-sm font-bold text-danger ring-1 ring-danger/25 transition-colors hover:bg-danger/5 active:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4">
              <path
                d="M6 3H3.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1H6M10.5 5.5 13 8l-2.5 2.5M13 8H6.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {preparing ? "확인하는 중…" : buttonLabel}
          </button>
        </div>
      ) : (
        <Button
          variant="secondary"
          className="!text-danger"
          disabled={preparing || busy}
          onClick={() => void open()}
        >
          {preparing ? "확인하는 중…" : buttonLabel}
        </Button>
      )}
      <ConfirmDialog
        open={confirm !== null}
        tone="danger"
        title={confirm?.title ?? ""}
        confirmLabel={confirm?.confirmLabel ?? ""}
        busyLabel="나가는 중…"
        busy={busy}
        error={error}
        onConfirm={() => void leave()}
        onClose={() => {
          setConfirm(null);
          setError(null);
        }}
      >
        <p>{confirm?.body}</p>
      </ConfirmDialog>
    </>
  );
}

// 약속행 사이드바의 작은 글자 버튼
const TEXT_BUTTON = `rounded px-1.5 py-1.5 font-bold text-sub hover:text-text hover:underline underline-offset-2 disabled:opacity-50 ${FOCUS_RING}`;

// 참여 뒤 화면 아래쪽의 "내 참여" 영역: 로그아웃(이 기기·모든 기기)과 약속 나가기
export function SessionPanel({
  promiseId,
  resolveLeaveSituation,
  onExit,
  onRelink,
  side,
}: {
  promiseId: string;
  resolveLeaveSituation: () => Promise<LeaveSituation>;
  onExit: (notice: string, mode: "register" | "login") => void;
  onRelink: () => void;
  // 약속행 사이드바 카드 「내 참여 정보」: 닉네임·역할·제출 상태를 위에 두고 회색 버튼을 세로로
  side?: { nickname: string; roleLabel: string; status: ReactNode };
}) {
  const [askAll, setAskAll] = useState(false);
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function logout(allDevices: boolean) {
    if (busy) return;
    setBusy(allDevices ? "all" : "one");
    setError(null);
    const query = allDevices ? "?allDevices=true" : "";
    const result = await callApi<null>(
      `/api/v1/promises/${encodeURIComponent(promiseId)}/auth/session${query}`,
      { method: "DELETE" },
    );
    const action = result.ok ? { kind: "done" as const } : classifyLogoutFailure(result);
    if (action.kind === "done") {
      onExit(LOGGED_OUT_NOTICE, "login");
      return;
    }
    setBusy(null);
    if (action.kind === "retry") {
      setError(action.message);
      return;
    }
    onRelink();
  }

  return (
    <section
      aria-label="내 참여"
      className={
        side
          ? "rounded-2xl bg-paper p-5 shadow-[0_2px_10px_rgb(31_43_67/0.05)]"
          : `${PANEL} mt-8 p-4 @min-[40rem]:p-5`
      }
    >
      {side ? (
        <>
          <h2 className="text-base font-bold">내 참여 정보</h2>
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-2xl font-extrabold">{side.nickname}</p>
            <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-bold text-sub">
              {side.roleLabel}
            </span>
          </div>
          <div className="mt-4 border-t border-line pt-3 text-sm font-bold text-blue">
            {side.status}
          </div>
        </>
      ) : (
        <>
          <h2 className="text-sm font-medium">내 참여</h2>
          <p className="mt-1 text-sm text-sub">
            로그아웃해도 참여와 제출한 시간은 그대로예요. 닉네임과 PIN으로 다시 로그인할 수 있어요.
            이 기기에서 제출하지 않은 입력은 지워져요.
          </p>
        </>
      )}
      {side ? (
        // 약속행 사이드바: 자주 쓰지 않는 동작이라 작은 글자 버튼 한 줄로
        <div className="mt-5 border-t border-line pt-3 text-xs [&>div]:-ml-1.5">
          <div className="flex flex-wrap items-center gap-x-1">
            <button
              type="button"
              className={TEXT_BUTTON}
              disabled={busy !== null}
              onClick={() => void logout(false)}
            >
              {busy === "one" ? "로그아웃하는 중…" : "이 기기에서 로그아웃"}
            </button>
            <span aria-hidden="true" className="text-line">
              |
            </span>
            <button
              type="button"
              className={TEXT_BUTTON}
              disabled={busy !== null}
              onClick={() => {
                setError(null);
                setAskAll(true);
              }}
            >
              모든 기기에서 로그아웃
            </button>
          </div>
          <div>
            <LeaveControl
              promiseId={promiseId}
              resolveSituation={resolveLeaveSituation}
              onLeft={(cancelled) => onExit(leftNotice(cancelled), "register")}
              onRelink={onRelink}
              look="text"
            />
          </div>
          <p className="mt-2 text-[11px] leading-4 text-sub">
            로그아웃해도 참여와 제출한 시간은 그대로예요. 닉네임과 PIN으로 다시 로그인할 수 있어요.
            이 기기에서 제출하지 않은 입력은 지워져요.
          </p>
        </div>
      ) : (
        <div className="mt-3 grid gap-2 @min-[40rem]:grid-cols-3">
          <Button variant="secondary" disabled={busy !== null} onClick={() => void logout(false)}>
            {busy === "one" ? "로그아웃하는 중…" : "이 기기에서 로그아웃"}
          </Button>
          <Button
            variant="secondary"
            disabled={busy !== null}
            onClick={() => {
              setError(null);
              setAskAll(true);
            }}
          >
            모든 기기에서 로그아웃
          </Button>
          <LeaveControl
            promiseId={promiseId}
            resolveSituation={resolveLeaveSituation}
            onLeft={(cancelled) => onExit(leftNotice(cancelled), "register")}
            onRelink={onRelink}
          />
        </div>
      )}
      {error && !askAll && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={askAll}
        title={LOGOUT_ALL_CONFIRM.title}
        confirmLabel={LOGOUT_ALL_CONFIRM.confirmLabel}
        busyLabel="로그아웃하는 중…"
        busy={busy === "all"}
        error={error}
        onConfirm={() => void logout(true)}
        onClose={() => {
          setAskAll(false);
          setError(null);
        }}
      >
        <p>{LOGOUT_ALL_CONFIRM.body}</p>
      </ConfirmDialog>
    </section>
  );
}
