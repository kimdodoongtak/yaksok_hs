"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/common/modal";
import { AnimalAvatar } from "@/components/common/animal-avatar";
import { Button, Notice } from "@/components/common/ui";
import { callApi, type ApiResult } from "@/components/create-promise/api";
import type { AvailabilityResponse } from "@/components/availability/snapshot";
import { parseSlotList } from "@/lib/availability/sync";
import {
  classifyCandidatesFailure,
  classifyConfirmFailure,
  type RoomAction,
} from "@/lib/result/failure";
import {
  appendCandidates,
  candidatePeople,
  formatSeoulRange,
  spanStarts,
  isAvailableThroughout,
  type CandidateItem,
} from "@/lib/result/format";
import { PAGE_SIZE, promisePath, type CandidatePage } from "./api-types";
import type { GridConfirmPick } from "./sidebar-slot";

// 후보 화면 (STATE-API-10, STATE-API-05). closed에서 모든 참여자가 보고, 방장에게만 후보마다 확정 버튼
// - 상위 5개(RESULT-06-01), "더 보기"는 다음 offset. 겹치는 후보(RESULT-07-02 ❗미결)는 묶지 않고 각각 보인다
// - 공통 가능 인원만 보인다. 이름(RESULT-10-01)·비율(RESULT-05-03)·미제출자(RESULT-05-01)는 미결이라 보이지 않는다
// - 방장이 가능하다고 하지 않은 후보를 확정할 때는 방장 불참을 안내한다(RESULT-04-02)

type HostMe = { submitted: boolean; slots: number[] };
type Person = {
  participantId: string;
  nickname: string;
  isHost: boolean;
  submitted: boolean;
  slots: number[];
};
type PageReply = { id: number; offset: number; result: ApiResult<CandidatePage> };

type ListState = {
  items: CandidateItem[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
};

export function CandidatesPanel({
  promiseId,
  canConfirm,
  onConfirmed,
  onAction,
  request = null,
}: {
  promiseId: string;
  canConfirm: boolean;
  onConfirmed: () => void;
  onAction: (action: RoomAction) => void;
  request?: (GridConfirmPick & { n: number }) | null; // 시간표 ★ 칸에서 고른 후보(약속행). n이 바뀔 때마다 확정 창을 연다
}) {
  const [list, setList] = useState<ListState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [asking, setAsking] = useState<CandidateItem | null>(null);
  const [confirming, setConfirming] = useState(false);
  // 연속 후보에서 방장이 고른 시작(spanStarts 순번). 후보를 새로 열면 0(가장 이른 시작)
  const [pick, setPick] = useState(0);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [hostMe, setHostMe] = useState<HostMe | null>(null);
  // 후보마다 가능한 사람 명단(약속행). 모두의 시간 말풍선과 같은 응답을 쓴다
  const [people, setPeople] = useState<Person[]>([]);
  // 명단이 5명을 넘는 후보 중 「더 보기」로 펼친 것(startAt)
  const [openNames, setOpenNames] = useState<ReadonlySet<string>>(new Set());

  // 시간표에서 고른 후보로 확정 창을 연다(n이 바뀐 렌더에서 한 번). 처음 골라 둘 시작은 누른 칸을 품는 가장 이른 시작
  const [seenRequest, setSeenRequest] = useState(0);
  if (request && canConfirm && request.n !== seenRequest) {
    setSeenRequest(request.n);
    const item: CandidateItem = {
      startAt: request.startAt,
      endAt: request.endAt,
      latestStartAt: request.latestStartAt,
      availableParticipantCount: request.availableParticipantCount,
    };
    const index = spanStarts(item).findIndex((s) => s.startAt === request.pickStart);
    setAsking(item);
    setPick(Math.max(index, 0));
    setConfirmError(null);
  }
  const requestRef = useRef(0); // 다시 조회하면 그 전 요청의 응답은 버린다

  // 요청(상태 변경 없음)과 응답 반영을 나눈다. 다시 조회하면 그 전 요청의 응답은 버린다
  const requestPage = useCallback(
    async (offset: number): Promise<PageReply> => {
      const id = ++requestRef.current;
      const result = await callApi<CandidatePage>(
        promisePath(promiseId, `/candidates?limit=${PAGE_SIZE}&offset=${offset}`),
      );
      return { id, offset, result };
    },
    [promiseId],
  );

  const applyPage = useCallback(
    ({ id, offset, result }: PageReply) => {
      if (id !== requestRef.current) return;
      setLoading(false);
      if (!result.ok) {
        const action = classifyCandidatesFailure(result);
        if (action.kind === "retry") setLoadError(action.message);
        else onAction(action);
        return;
      }
      const page = result.data;
      setList((current) => ({
        items:
          offset === 0 || !current
            ? appendCandidates([], page.candidates)
            : appendCandidates(current.items, page.candidates),
        total: page.total,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
      }));
    },
    [onAction],
  );

  // 더 보기·다시 시도·후보 재조회
  function load(offset: number) {
    setLoading(true);
    setLoadError(null);
    void requestPage(offset).then(applyPage);
  }

  // 화면에 들어올 때 첫 페이지를 한 번 조회한다
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const reply = await requestPage(0);
      if (!cancelled) applyPage(reply);
    })();
    return () => {
      cancelled = true;
    };
  }, [requestPage, applyPage]);

  // 후보별 명단과 방장 불참 안내용 본인 가능 시간. 실패하면 명단·안내 없이 목록만 보인다
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await callApi<AvailabilityResponse>(promisePath(promiseId, "/availability"));
      if (cancelled || !result.ok) return;
      setHostMe({
        submitted: result.data.me.submitted,
        slots: parseSlotList(result.data.me.slots),
      });
      setPeople(
        result.data.participants.map((person) => ({
          participantId: person.participantId,
          nickname: person.nickname,
          isHost: person.isHost,
          submitted: true, // 미제출은 서버가 빈 목록으로 준다 → 어느 후보에도 들지 않는다
          slots: parseSlotList(person.availableSlots),
        })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [promiseId]);

  async function confirm(choice: { startAt: string }) {
    if (confirming) return;
    setConfirming(true);
    setConfirmError(null);
    const result = await callApi<unknown>(promisePath(promiseId, "/confirmation"), {
      method: "POST",
      body: { startAt: choice.startAt },
    });
    setConfirming(false);
    if (result.ok) {
      setAsking(null);
      setConfirmed(true);
      onConfirmed();
      return;
    }
    const action = classifyConfirmFailure(result);
    switch (action.kind) {
      case "retry":
        // 확인 창을 열어 둔 채 다시 누를 수 있다. 응답이 유실됐다면 다음 요청이 409 → 결과 화면
        setConfirmError(action.message);
        return;
      case "refetch_candidates":
        setAsking(null);
        setNotice(action.notice);
        void load(0);
        return;
      default:
        setAsking(null);
        onAction(action);
    }
  }

  if (confirmed) {
    return (
      <Panel>
        <p role="status" className="py-6 text-center text-sub">
          확정했어요. 결과를 불러오고 있어요…
        </p>
      </Panel>
    );
  }

  // 약속행: 최소 시간보다 긴 연속 후보는 하나로 보여 주고, 확정할 때 시작 시간을 고른다
  const starts = asking ? spanStarts(asking) : [];
  const chosen = starts[Math.min(pick, starts.length - 1)] ?? null;

  const hostAbsent =
    chosen !== null &&
    hostMe !== null &&
    !isAvailableThroughout(hostMe, chosen.startAt, chosen.endAt);

  const askingRange = chosen ? formatSeoulRange(chosen.startAt, chosen.endAt) : null;

  return (
    <Panel>
      {/* 약속행: 시간표 옆 「후보」 탭 안. 화면 제목은 위 진행 단계·사이드바 「마감」이 대신한다 */}
      <h2 className="sr-only">후보 시간</h2>
      <p className="text-xs text-sub">
        {canConfirm
          ? "함께 가능한 사람이 많은 순서예요"
          : "함께 가능한 사람이 많은 순서예요 · 방장이 확정할 때까지 기다려 주세요"}
      </p>

      {notice && (
        <Notice tone="attention" className="mt-4" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}

      {list === null ? (
        <div className="py-8 text-center text-sub">
          {loadError ? (
            <LoadError message={loadError} onRetry={() => void load(0)} />
          ) : (
            <p role="status">후보를 불러오고 있어요…</p>
          )}
        </div>
      ) : list.items.length === 0 ? (
        <Notice tone="attention" className="mt-4">
          <p className="font-medium">함께 가능한 시간이 없어요</p>
          <p className="mt-1 text-sub">
            2명 이상이 같은 시간에 가능해야 후보가 돼요. 시간표에서 응답을 확인할 수 있어요.
          </p>
        </Notice>
      ) : (
        <>
          <ol className="mt-4 space-y-2.5">
            {list.items.map((candidate, index) => {
              const { date, time } = formatSeoulRange(candidate.startAt, candidate.endAt);
              const names = candidatePeople(people, candidate);
              const namesOpen = openNames.has(candidate.startAt);
              const shownNames = namesOpen ? names : names.slice(0, NAME_LIMIT);
              const open = asking?.startAt === candidate.startAt;
              return (
                <li
                  key={candidate.startAt}
                  className={`rounded-2xl border px-4 py-3.5 ${open ? "border-blue" : index === 0 ? "border-blue-line bg-blue-soft/50" : "border-line"}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      aria-label={`${index + 1}순위`}
                      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${index === 0 ? "bg-blue text-white" : "bg-muted text-sub"}`}
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-text">{date}</p>
                      <p className="text-sm text-sub">
                        {time}
                        {spanStarts(candidate).length > 1 && " · 시작 시간 선택"}
                      </p>
                    </div>
                    <span className="shrink-0 pt-0.5 text-sm font-bold text-blue">
                      {candidate.availableParticipantCount}명
                    </span>
                  </div>
                  {names.length > 0 && (
                    <ul aria-label="가능한 사람" className="mt-2.5 flex flex-wrap gap-1.5 pl-10">
                      {shownNames.map((person) => (
                        <li
                          key={person.participantId}
                          className="flex items-center gap-1 rounded-full bg-paper py-0.5 pr-2.5 pl-0.5 text-xs font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-line)]"
                        >
                          <AnimalAvatar index={Math.max(0, people.indexOf(person))} size={20} />
                          {person.nickname}
                          {person.isHost && <span className="text-blue">방장</span>}
                        </li>
                      ))}
                      {names.length > NAME_LIMIT && (
                        <li>
                          <button
                            type="button"
                            aria-expanded={namesOpen}
                            onClick={() =>
                              setOpenNames((prev) => {
                                const next = new Set(prev);
                                if (namesOpen) next.delete(candidate.startAt);
                                else next.add(candidate.startAt);
                                return next;
                              })
                            }
                            className="h-full rounded-full bg-muted px-2.5 py-0.5 text-xs font-bold text-sub hover:text-blue"
                          >
                            {namesOpen ? "접기" : `+${names.length - NAME_LIMIT}명`}
                          </button>
                        </li>
                      )}
                    </ul>
                  )}
                  {canConfirm && (
                    <button
                      type="button"
                      disabled={confirming}
                      onClick={() => {
                        setAsking(candidate);
                        setPick(0);
                        setConfirmError(null);
                      }}
                      className="mt-3 w-full rounded-xl bg-blue-soft py-2 text-sm font-bold text-blue hover:bg-blue hover:text-white disabled:opacity-50"
                    >
                      이 시간으로 확정
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {loadError && (
            <div className="mt-3 text-center">
              <LoadError message={loadError} onRetry={() => void load(list.nextOffset ?? 0)} />
            </div>
          )}
          {list.hasMore && list.nextOffset !== null && !loadError && (
            <div className="mt-3">
              <Button
                variant="secondary"
                disabled={loading}
                onClick={() => void load(list.nextOffset as number)}
              >
                {loading ? "불러오는 중…" : `더 보기 (${list.items.length}/${list.total})`}
              </Button>
            </div>
          )}
        </>
      )}

      {/* 확정 확인 (Figma ConfirmScheduleDialog). 재조율(STATE-API-06)로 다시 열 수 있어 "수정할 수 없어요"는 쓰지 않는다 */}
      <ConfirmDialog
        open={canConfirm && asking !== null}
        title="이 시간으로 확정할까요?"
        confirmLabel="약속 확정하기"
        busyLabel="확정하는 중…"
        busy={confirming}
        error={confirmError}
        onConfirm={() => chosen && void confirm(chosen)}
        onClose={() => {
          setAsking(null);
          setConfirmError(null);
        }}
      >
        {starts.length > 1 && (
          <div>
            <p className="mb-2 text-sm font-medium text-ink">시작 시간 고르기</p>
            <div role="radiogroup" aria-label="시작 시간" className="flex flex-wrap gap-2">
              {starts.map((s, i) => {
                const on = s === chosen;
                return (
                  <button
                    key={s.startAt}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={confirming}
                    onClick={() => setPick(i)}
                    className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                      on
                        ? "border-blue bg-blue text-white"
                        : "border-line bg-paper text-ink hover:border-blue"
                    }`}
                  >
                    {formatSeoulRange(s.startAt, s.endAt).time}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {askingRange && asking && (
          <div className="rounded-field border border-blue px-4 py-4 text-center text-ink">
            <p className="font-medium">{askingRange.date}</p>
            <p className="mt-0.5">
              {askingRange.time} · {asking.availableParticipantCount}명 가능
            </p>
          </div>
        )}
        <p>
          확정하면 참여자 모두에게 결과가 보여요. 나중에 방장 메뉴의 다시 열기로 다시 조율할 수
          있어요.
        </p>
        {hostAbsent && (
          <Notice tone="attention">
            방장님은 이 시간에 가능하다고 응답하지 않았어요. 방장 없이 만나는 일정이 돼요.
          </Notice>
        )}
      </ConfirmDialog>
    </Panel>
  );
}

const NAME_LIMIT = 5; // 명단은 5명까지 보이고 나머지는 「+N명」으로 연다

// 시간표의 「후보」 탭 카드 안에 들어가므로 따로 테두리·여백을 두지 않는다
function Panel({ children }: { children: React.ReactNode }) {
  return <div>{children}</div>;
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p className="text-sm text-danger">{message}</p>
      <div className="mx-auto w-40">
        <Button variant="secondary" onClick={onRetry}>
          다시 시도
        </Button>
      </div>
    </div>
  );
}
