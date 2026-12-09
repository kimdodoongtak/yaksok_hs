"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/common/modal";
import { Button, Notice } from "@/components/common/ui";
import { FloatingToast, useToast } from "@/components/common/toast";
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
  durationText,
  formatSeoulRange,
  spanStarts,
  spanEnds,
  isAvailableThroughout,
  type CandidateItem,
} from "@/lib/result/format";
import { PAGE_SIZE, promisePath, type CandidatePage } from "./api-types";
import type { GridConfirmPick } from "./sidebar-slot";
import { toSeoulIsoString } from "@/lib/time/seoul";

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
  const { toast, show: showToast, clear: clearToast } = useToast();
  const [asking, setAsking] = useState<CandidateItem | null>(null);
  const [confirming, setConfirming] = useState(false);
  // 연속 후보에서 방장이 고른 시작(spanStarts 순번)과 끝(null = 후보 끝까지).
  // 후보를 새로 열면 이어진 구간 전체(가장 이른 시작 ~ 후보 끝)가 기본이고, 방장이 그 안에서 줄인다
  const [pick, setPick] = useState(0);
  const [endPick, setEndPick] = useState<string | null>(null);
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
    setAsking(item);
    setPick(0);
    setEndPick(null);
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

  async function confirm(choice: { startAt: string; endAt: string }) {
    if (confirming) return;
    setConfirming(true);
    setConfirmError(null);
    const result = await callApi<unknown>(promisePath(promiseId, "/confirmation"), {
      method: "POST",
      body: { startAt: choice.startAt, endAt: choice.endAt },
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
        showToast(action.notice, "attention");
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
  const chosenStart = starts[Math.min(pick, starts.length - 1)]?.startAt ?? null;
  const ends = asking && chosenStart ? spanEnds(asking, chosenStart) : [];
  // 고른 끝이 새 시작으로는 너무 이르면 가장 이른 끝으로 당긴다. 아직 안 골랐으면 후보 끝까지
  const chosenEnd =
    (endPick === null
      ? ends[ends.length - 1]
      : ends.includes(endPick)
        ? endPick
        : Date.parse(endPick) < Date.parse(ends[0] ?? endPick)
          ? ends[0]
          : ends[ends.length - 1]) ?? null;
  const chosen = chosenStart && chosenEnd ? { startAt: chosenStart, endAt: chosenEnd } : null;

  const hostAbsent =
    chosen !== null &&
    hostMe !== null &&
    !isAvailableThroughout(hostMe, chosen.startAt, chosen.endAt);

  return (
    <Panel>
      {/* 약속행: 시간표 옆 「후보」 탭 안. 화면 제목은 위 진행 단계·사이드바 「마감」이 대신한다 */}
      <h2 className="sr-only">후보 시간</h2>
      <p className="text-[13px] text-sub">
        {canConfirm
          ? "다 같이 만날 수 있는 시간을 모아봤어요 ✨"
          : "방장이 확정할 때까지 기다려 주세요 ✨"}
      </p>

      <FloatingToast toast={toast} onClose={clearToast} />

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
          <StampInk />
          <ol className="mt-3 space-y-3.5 rounded-[22px] bg-[#e4e7ee] p-3">
            {list.items.map((candidate, index) => {
              const { date, time } = formatSeoulRange(candidate.startAt, candidate.endAt);
              const names = candidatePeople(people, candidate);
              const namesOpen = openNames.has(candidate.startAt);
              const shownNames = namesOpen ? names : names.slice(0, NAME_LIMIT);
              const top = index === 0;
              const flexible = spanStarts(candidate).length > 1;
              const total = people.length;
              const everyone = total > 0 && candidate.availableParticipantCount >= total;
              return (
                <li
                  key={candidate.startAt}
                  className={
                    top
                      ? "drop-shadow-[0_5px_10px_rgb(36_52_120/0.22)]"
                      : "drop-shadow-[0_1px_2px_rgb(36_52_120/0.16)]"
                  }
                >
                  {/* 결과 화면 날짜 문구와 같은 전체 날짜(화면 낭독기·확인용) */}
                  <p className="sr-only">{date}</p>
                  {/* 입장권(약속행): 연회색 종이, 좌우 톱니 가장자리, 꼬리표 앞 절취선과 반달 홈. 글씨는 앱 글꼴 그대로 */}
                  <div className="flex bg-[#f8f9fb]" style={TICKET_MASK}>
                    <div className="min-w-0 flex-1 pt-4 pr-4 pb-3.5 pl-6">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="text-xs font-bold tracking-wide text-sub"
                        >
                          {date}
                        </span>
                        {top && (
                          <span className="shrink-0 rounded-full bg-blue-soft px-2 py-0.5 text-[11px] font-extrabold text-blue">
                            가장 많이 겹쳐요
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 font-ticket text-[26px] leading-tight font-bold tracking-[-0.04em] whitespace-nowrap text-[#3d4a63]">
                        {time}
                      </p>
                      {flexible && (
                        <span className="mt-2 inline-block rounded-full bg-faint px-2 py-0.5 text-[11px] font-bold text-sub">
                          확정할 때 시간 줄일 수 있어요
                        </span>
                      )}

                      {/* 인원 · 가능한 사람(닉네임만) 한 줄 */}
                      <div className="mt-2.5 flex items-center gap-2 border-t border-dashed border-[#dde3f0] pt-2">
                        <span className="shrink-0 text-xs font-bold text-sub">
                          <span className="text-blue">
                            <span className="font-ticket text-[18px] leading-none font-bold">
                              {candidate.availableParticipantCount}
                            </span>
                            명
                          </span>{" "}
                          {everyone ? "모두 가능 🎉" : "가능"}
                        </span>
                        {names.length > 0 && (
                          <p
                            aria-label="가능한 사람"
                            className={`min-w-0 text-xs leading-relaxed text-sub ${namesOpen ? "break-keep" : "truncate"}`}
                          >
                            {shownNames.map((person, i) => (
                              <span key={person.participantId}>
                                {i > 0 && ", "}
                                <span className="font-bold text-text">{person.nickname}</span>
                                {person.isHost && <span className="text-blue">(방장)</span>}
                              </span>
                            ))}
                          </p>
                        )}
                        {names.length > NAME_LIMIT && (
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
                            className="shrink-0 rounded-full bg-faint px-2 py-0.5 text-[11px] font-bold text-sub hover:text-blue"
                          >
                            {namesOpen ? "접기" : `+${names.length - NAME_LIMIT}명`}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 꼬리표: 절취선 · 순위 도장 · 확정 */}
                    <div className="flex w-[88px] shrink-0 flex-col items-center justify-center gap-3 border-l-2 border-dashed border-[#cfd6e8] py-4 pr-3.5 pl-2.5">
                      <RankStamp rank={index + 1} />
                      {canConfirm && (
                        <button
                          type="button"
                          aria-label="이 시간으로 확정"
                          disabled={confirming}
                          onClick={() => {
                            setAsking(candidate);
                            setPick(0);
                            setEndPick(null);
                            setConfirmError(null);
                          }}
                          className={`h-8 w-full rounded-full text-[13px] font-extrabold transition-colors disabled:opacity-50 ${
                            top
                              ? "bg-blue text-white hover:bg-ink"
                              : "bg-blue-soft text-blue hover:bg-blue hover:text-white"
                          }`}
                        >
                          확정
                        </button>
                      )}
                    </div>
                  </div>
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
            <button
              type="button"
              disabled={loading}
              onClick={() => void load(list.nextOffset as number)}
              className="mt-2.5 flex h-11 w-full items-center justify-center gap-1 rounded-[14px] text-sm font-bold text-sub hover:bg-bg hover:text-blue disabled:opacity-50"
            >
              {loading ? "불러오는 중…" : `후보 더 보기 · ${list.items.length}/${list.total}`}
            </button>
          )}
        </>
      )}

      {/* 확정 확인 (Figma ConfirmScheduleDialog). 재조율(STATE-API-06)로 다시 열 수 있어 "수정할 수 없어요"는 쓰지 않는다 */}
      <ConfirmDialog
        open={canConfirm && asking !== null}
        icon="calendar"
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
        {asking && chosen && (
          <RangePicker
            span={asking}
            starts={starts.map((item) => item.startAt)}
            ends={ends}
            chosen={chosen}
            count={asking.availableParticipantCount}
            disabled={confirming}
            onStart={(value) => setPick(starts.findIndex((item) => item.startAt === value))}
            onEnd={setEndPick}
          />
        )}
        <p className="text-center text-sm text-sub">확정하면 모두에게 바로 보여요</p>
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
// 후보 카드(약속행): 입장권 모양(연회색 종이·톱니·절취선). 글씨는 읽기 쉽게 앱 글꼴 그대로
// 마스크: 좌우 톱니(반지름 5px 반원이 13px마다) + 꼬리표(오른쪽 78px) 앞 위아래 반달 홈(반지름 9px). 모두 겹친 부분만 남긴다
const STUB = "78px";
const hole = (at: string, r: number) =>
  `radial-gradient(circle ${r}px at ${at}, transparent 97%, #000 100%)`;
const TICKET_MASK_LAYERS = [
  hole(`calc(100% - ${STUB}) 0`, 9),
  hole(`calc(100% - ${STUB}) 100%`, 9),
  `${hole("0 50%", 5)} 0 0 / 100% 13px repeat-y`,
  `${hole("100% 50%", 5)} 0 0 / 100% 13px repeat-y`,
].join(", ");
const TICKET_MASK = {
  mask: TICKET_MASK_LAYERS,
  maskComposite: "intersect",
  WebkitMask: TICKET_MASK_LAYERS,
  WebkitMaskComposite: "source-in",
} as const;

// 시간표의 「후보」 탭 카드 안에 들어가므로 따로 테두리·여백을 두지 않는다
function Panel({ children }: { children: React.ReactNode }) {
  return <div>{children}</div>;
}

// 순위 도장(약속행 티켓): 두 겹 테두리, 비스듬히 찍힌 각도, 잉크가 고르지 않게 묻은 질감(StampInk 필터).
// 1위는 인주(빨강), 나머지는 파랑 잉크
function RankStamp({ rank }: { rank: number }) {
  const best = rank === 1;
  return (
    <span
      aria-label={`${rank}순위`}
      className={`relative flex size-[58px] items-center justify-center rounded-full ${
        best ? "-rotate-[14deg] text-[#d6423a]" : "rotate-[8deg] text-[#3552cf]"
      }`}
      style={{ filter: `url(#${STAMP_INK_ID})`, opacity: 0.92 }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full border-[2.5px] border-current"
      />
      <span
        aria-hidden="true"
        className="absolute inset-[4px] rounded-full border border-current"
      />
      <span aria-hidden="true" className="flex flex-col items-center leading-none">
        <span className="text-[10px] font-extrabold tracking-[0.1em]">
          {best ? "추천" : "후보"}
        </span>
        <span className="font-ticket text-[22px] leading-[0.95] font-bold">
          {rank}
          <span className="font-sans text-[10px] font-extrabold">위</span>
        </span>
      </span>
    </span>
  );
}

// 도장 잉크 질감: 가장자리를 살짝 흔들고(번짐) 군데군데 잉크가 덜 묻게(얼룩) 만든다
const STAMP_INK_ID = "ticket-stamp-ink";
function StampInk() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <filter id={STAMP_INK_ID}>
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.85"
          numOctaves="2"
          seed="7"
          result="noise"
        />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.1" result="rough" />
        <feColorMatrix
          in="noise"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 1.6"
          result="speckle"
        />
        <feComposite in="rough" in2="speckle" operator="in" />
      </filter>
    </svg>
  );
}

// 확정 창의 시간 고르기(약속행). 함께 되는 구간을 시간표처럼 30분 칸으로 늘어놓고, 양 끝 손잡이를 끌어 줄인다.
// 칸을 누르면 가까운 쪽 끝이 그리로 온다. 30분 단위로 붙고, 최소 시간보다 짧게는 못 줄인다. 키보드는 ←·→
const HALF_HOUR = 30 * 60_000;
function RangePicker({
  span,
  starts,
  ends,
  chosen,
  count,
  disabled,
  onStart,
  onEnd,
}: {
  span: CandidateItem;
  starts: string[];
  ends: string[];
  chosen: { startAt: string; endAt: string };
  count: number;
  disabled: boolean;
  onStart: (value: string) => void;
  onEnd: (value: string) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<"start" | "end" | null>(null);
  // 한 번이라도 만지면 "줄일 수 있어요" 꿈틀 애니메이션을 멈춘다
  const [touched, setTouched] = useState(false);
  const hint = touched ? "" : "range-hint";
  // 최소 시간보다 줄이려 하면 진동 + 빨간색 + 안내 문구로 "여기까지"를 알려 준다
  const [wall, setWall] = useState(false);
  const [wallNote, setWallNote] = useState(false);
  const atWall = useRef(false);
  const wallTimers = useRef<number[]>([]);
  const from = Date.parse(span.startAt);
  const cells = Math.max(1, Math.round((Date.parse(span.endAt) - from) / HALF_HOUR));
  // 경계 번호(0 = 구간 시작, cells = 구간 끝)
  const at = (iso: string) => Math.round((Date.parse(iso) - from) / HALF_HOUR);
  const s = at(chosen.startAt);
  const e = at(chosen.endAt);
  const maxStart = at(starts[starts.length - 1] ?? chosen.startAt);
  const minLength = at(ends[0] ?? chosen.endAt) - s; // 최소 시간(칸 수)
  const iso = (boundary: number) => toSeoulIsoString(new Date(from + boundary * HALF_HOUR));
  const adjustable = starts.length > 1 || ends.length > 1;
  const picked = formatSeoulRange(chosen.startAt, chosen.endAt);

  const hitWall = (blocked: boolean) => {
    if (!blocked) {
      atWall.current = false;
      return;
    }
    if (atWall.current) return; // 벽에 붙어 있는 동안은 한 번만
    atWall.current = true;
    wallTimers.current.forEach(clearTimeout);
    setWall(true);
    setWallNote(true);
    navigator.vibrate?.(30); // 안드로이드만 지원(아이폰 사파리는 무시)
    wallTimers.current = [
      window.setTimeout(() => setWall(false), 400),
      window.setTimeout(() => setWallNote(false), 1800),
    ];
  };
  useEffect(() => () => wallTimers.current.forEach(clearTimeout), []);
  const moveStart = (b: number) => {
    hitWall(b > e - minLength);
    onStart(iso(Math.max(0, Math.min(b, maxStart, e - minLength))));
  };
  const moveEnd = (b: number) => {
    hitWall(b < s + minLength);
    onEnd(iso(Math.min(cells, Math.max(b, s + minLength))));
  };
  const boundaryAt = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    return Math.round(((clientX - box.left) / box.width) * cells);
  };

  return (
    <div>
      <p className="text-center text-sm font-bold text-sub">{picked.date}</p>
      <p className="mt-1 text-center text-[28px] leading-tight font-extrabold tracking-tight text-text tabular-nums">
        {picked.time}
      </p>
      <p className="mt-1 text-center text-sm text-sub">
        {durationText(chosen.startAt, chosen.endAt)} · {count}명 가능
      </p>

      {adjustable && (
        <div className="mt-9 px-3">
          <div
            ref={track}
            className={`relative h-8 touch-none select-none ${disabled ? "pointer-events-none opacity-60" : "cursor-pointer"}`}
            onPointerDown={(event) => {
              const b = boundaryAt(event.clientX);
              // 가까운 손잡이를 잡는다(같은 거리면 바깥쪽으로 나가는 쪽)
              const side = b < s || Math.abs(b - s) < Math.abs(b - e) ? "start" : "end";
              setDragging(side);
              setTouched(true);
              event.currentTarget.setPointerCapture(event.pointerId);
              if (side === "start") moveStart(b);
              else moveEnd(b);
            }}
            onPointerMove={(event) => {
              if (!dragging) return;
              const b = boundaryAt(event.clientX);
              if (dragging === "start") moveStart(b);
              else moveEnd(b);
            }}
            onPointerUp={() => {
              setDragging(null);
              atWall.current = false;
            }}
            onPointerCancel={() => {
              setDragging(null);
              atWall.current = false;
            }}
          >
            {/* 얇은 선 + 30분 눈금, 고른 부분만 파랗게 */}
            <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-blue-soft" />
            {Array.from({ length: cells - 1 }, (_, i) => i + 1).map((b) => (
              <span
                key={b}
                aria-hidden="true"
                style={{ left: `${(b / cells) * 100}%` }}
                className={`absolute top-1/2 h-1.5 w-px -translate-y-1/2 ${b > s && b < e ? "bg-white/60" : "bg-blue-line/60"}`}
              />
            ))}
            {/* 고른 구간(파란 선 + 손잡이). 최소 시간 벽에 닿으면 통째로 흔들린다 */}
            <div className={`absolute inset-0 ${wall ? "range-wall" : ""}`}>
              <div
                className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full transition-colors ${wall ? "bg-danger" : "bg-blue"} ${hint && `${hint}-fill`}`}
                style={{ left: `${(s / cells) * 100}%`, right: `${100 - (e / cells) * 100}%` }}
              />
              {(["start", "end"] as const).map((side) => {
                const b = side === "start" ? s : e;
                const label = picked.time.split(" – ")[side === "start" ? 0 : 1];
                return (
                  <span
                    key={side}
                    role="slider"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={side === "start" ? "시작 시간" : "끝 시간"}
                    aria-valuemin={side === "start" ? 0 : s + minLength}
                    aria-valuemax={side === "start" ? Math.min(maxStart, e - minLength) : cells}
                    aria-valuenow={b}
                    aria-valuetext={label}
                    onKeyDown={(event) => {
                      const delta =
                        event.key === "ArrowLeft" || event.key === "ArrowDown"
                          ? -1
                          : event.key === "ArrowRight" || event.key === "ArrowUp"
                            ? 1
                            : 0;
                      if (!delta) return;
                      event.preventDefault();
                      setTouched(true);
                      if (side === "start") moveStart(s + delta);
                      else moveEnd(e + delta);
                    }}
                    style={{ left: `${(b / cells) * 100}%` }}
                    className={`${hint && `${hint}-${side}`} absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] ${wall ? "border-danger" : "border-blue"} bg-paper shadow-[0_2px_6px_rgb(31_43_67/0.25)] transition-colors outline-none focus-visible:ring-4 focus-visible:ring-blue/30`}
                  >
                    {/* 손잡이 위 시간 말풍선 */}
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-full left-1/2 mb-2 -translate-x-1/2 rounded-md px-1.5 py-0.5 text-xs font-bold whitespace-nowrap tabular-nums transition-colors ${
                        wall
                          ? "bg-danger text-white"
                          : dragging === side
                            ? "bg-blue text-white"
                            : "bg-text text-white"
                      }`}
                    >
                      {label}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
          {/* 정시 눈금 글자 */}
          <div className="relative mt-1 h-4 text-[11px] text-sub tabular-nums">
            {Array.from({ length: cells + 1 }, (_, b) => b)
              .filter((b) => new Date(from + b * HALF_HOUR).getUTCMinutes() === 0)
              .map((b) => (
                <span
                  key={b}
                  style={{ left: `${(b / cells) * 100}%` }}
                  className="absolute -translate-x-1/2"
                >
                  {formatSeoulRange(iso(b), iso(b)).time.split(" – ")[0]}
                </span>
              ))}
          </div>
          <p
            aria-live="polite"
            className={`mt-1.5 h-5 text-center text-[13px] font-bold text-danger transition-opacity ${wallNote ? "opacity-100" : "opacity-0"}`}
          >
            {wallNote ? `최소 ${durationText(iso(0), iso(minLength))}이에요` : ""}
          </p>
        </div>
      )}
    </div>
  );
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
