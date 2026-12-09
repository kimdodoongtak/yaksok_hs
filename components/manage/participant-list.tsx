"use client";

import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/common/modal";
import { Badge, PANEL } from "@/components/common/ui";
import { callApi } from "@/components/create-promise/api";
import {
  promisePath,
  type ParticipantList,
  type ParticipantRow,
} from "@/components/result/api-types";
import { classifyRemoveFailure, type ManageAction } from "@/lib/manage/failure";
import { AnimalAvatar } from "@/components/common/animal-avatar";
import { usePersonView, useSideClose } from "@/components/result/sidebar-slot";

// 참여자 명단 (MEMBER-API-06)과 내보내기 (MEMBER-API-08) (027)
// - 모든 참여자가 본다. 등록순(서버 순서 그대로)·방장 표시·내 항목. 제출 여부는 API에 없어 보이지 않는다(MEMBER-08-02)
// - 내보내기는 방장에게만, 모집 중(상태 조회 collecting = 마감 전)일 때만, 본인 행에는 버튼이 없다
// - 명단 조회·폴링은 상위(PromiseRoom)가 한다. 여기서는 그리기와 내보내기 요청만 한다
export function ParticipantListPanel({
  promiseId,
  list,
  unstable,
  canRemove,
  onRemoved,
  onAction,
  defaultOpen = false,
  side = false,
}: {
  promiseId: string;
  list: ParticipantList | null;
  unstable: boolean; // 마지막 조회가 일시 실패했다(마지막 값을 보여 준다)
  canRemove: boolean;
  onRemoved: () => void;
  onAction: (action: ManageAction) => void;
  defaultOpen?: boolean; // 처음부터 펼쳐 둔다(시간 입력 화면 사이드바)
  side?: boolean; // 약속행 사이드바 카드: 접기 버튼 없이 늘 펼치고, 내 줄을 파랗게
}) {
  const [open, setOpen] = useState(defaultOpen);
  // 사이드바(side)에서 이름을 누르면 시간표가 그 사람의 시간을 보여 준다(약속행). 나를 누르면 내 시간
  const personView = usePersonView();
  const closeSide = useSideClose();
  const pickable = side && personView !== null;
  const [asking, setAsking] = useState<ParticipantRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(target: ParticipantRow) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await callApi<{ participantId: string }>(
      promisePath(promiseId, `/participants/${encodeURIComponent(target.participantId)}`),
      { method: "DELETE" },
    );
    setBusy(false);
    if (result.ok) {
      // 이미 내보낸 대상도 200이다. 명단을 다시 조회한다
      setAsking(null);
      onRemoved();
      return;
    }
    const action = classifyRemoveFailure(result);
    if (action.kind === "retry") {
      setError(action.message);
      return;
    }
    setAsking(null);
    onAction(action);
  }

  const count = list ? `${list.currentParticipantCount} / ${list.participantLimit}명` : "…";

  return (
    <section
      aria-label="참여자 명단"
      className={
        side
          ? "rounded-2xl bg-paper p-5 shadow-[0_2px_10px_rgb(31_43_67/0.05)]"
          : `${PANEL} mb-4 px-4 py-3 @min-[40rem]:px-5`
      }
    >
      <div className="flex items-center gap-3">
        <p className={`min-w-0 flex-1 ${side ? "text-base" : "text-sm"}`}>
          <span className={side ? "font-bold" : "font-medium"}>참여자</span>{" "}
          <span className="text-sub" aria-label="현재 인원 / 정원">
            {count}
          </span>
        </p>
        {!side && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls="participant-rows"
            className="shrink-0 text-sm font-medium text-blue underline-offset-2 hover:underline"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "명단 접기" : "명단 보기"}
          </button>
        )}
      </div>

      {(open || side) && (
        <div id="participant-rows" className={side ? "mt-3" : "mt-3 border-t border-line pt-2"}>
          {unstable && (
            <p className="mb-2 text-xs text-sub">
              명단을 새로 불러오지 못했어요. 마지막 명단이에요.
            </p>
          )}
          {!list ? (
            <p role="status" className="py-2 text-sm text-sub">
              명단을 불러오고 있어요…
            </p>
          ) : (
            <ol className={side ? "space-y-1.5" : "divide-y divide-line"}>
              {list.participants.map((person, index) => (
                <li
                  key={person.participantId}
                  className={
                    side
                      ? `rounded-xl px-2.5 py-2 ${
                          (
                            personView?.person
                              ? personView.person === person.participantId
                              : person.isMe
                          )
                            ? "bg-blue-soft/70 ring-1 ring-blue/15"
                            : ""
                        }`
                      : "py-2"
                  }
                >
                  <div className="flex min-h-9 items-center gap-3">
                    <PersonButton
                      pickable={pickable}
                      pressed={
                        personView?.person
                          ? personView.person === person.participantId
                          : person.isMe
                      }
                      label={`${person.nickname}의 시간 보기`}
                      onPick={() => {
                        personView?.setPerson(person.isMe ? null : person.participantId);
                        closeSide();
                      }}
                    >
                      <span className={side ? "" : "rounded-full bg-faint p-0.5"}>
                        <AnimalAvatar index={index} size={side ? 34 : 32} />
                      </span>
                      <span
                        className={`min-w-0 flex-1 truncate text-left text-sm ${side ? `font-bold ${person.isMe ? "text-ink" : ""}` : ""}`}
                      >
                        {person.nickname}
                        {person.role === "host" && <Badge className="ml-1.5">방장</Badge>}
                        {person.isMe && (
                          <Badge tone="muted" className="ml-1.5">
                            나
                          </Badge>
                        )}
                      </span>
                    </PersonButton>
                    {canRemove && !person.isMe && (
                      <button
                        type="button"
                        className="shrink-0 rounded-control border border-line px-3 py-1.5 text-xs font-medium text-danger hover:bg-faint disabled:text-sub"
                        disabled={busy}
                        onClick={() => {
                          setAsking(person);
                          setError(null);
                        }}
                      >
                        내보내기
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <ConfirmDialog
        open={canRemove && asking !== null}
        tone="danger"
        title={asking ? `${asking.nickname}님을 내보낼까요?` : ""}
        confirmLabel="내보내기"
        busyLabel="내보내는 중…"
        busy={busy}
        error={error}
        onConfirm={() => asking && void remove(asking)}
        onClose={() => {
          setAsking(null);
          setError(null);
        }}
      >
        <p>이 약속에 다시 로그인할 수 없고, 입력은 집계에서 빠져요.</p>
      </ConfirmDialog>
    </section>
  );
}

// 사이드바 이름 줄: 누를 수 있으면 버튼(아이콘 + 이름), 아니면 그대로
function PersonButton({
  pickable,
  pressed,
  label,
  onPick,
  children,
}: {
  pickable: boolean;
  pressed: boolean;
  label: string;
  onPick: () => void;
  children: ReactNode;
}) {
  if (!pickable) return <>{children}</>;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onPick}
      className="-my-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 outline-none focus-visible:ring-2 focus-visible:ring-blue/40"
    >
      {children}
    </button>
  );
}
