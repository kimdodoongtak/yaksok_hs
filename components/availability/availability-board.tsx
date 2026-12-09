"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import useSWR from "swr";
import { ConfirmDialog } from "@/components/common/modal";
import { Badge, Button, Notice, PANEL_BOX } from "@/components/common/ui";
import {
  callApi,
  readStorage,
  removeStorage,
  writeStorage,
  type ApiResult,
  type MyParticipation,
} from "@/components/create-promise/api";
import { formatDateRange, formatDuration } from "@/lib/create-promise/format";
import { classifySubmitFailure, NOTICES } from "@/lib/availability/failure";
import { createIntake } from "@/lib/availability/intake";
import { formatSelectionSummary } from "@/lib/availability/summary";
import { seoulDateOf } from "@/lib/time/seoul";
import { decidePoll } from "@/lib/availability/poll";
import { editableDaySlots, toggleDay } from "@/lib/availability/grid";
import {
  dayPage,
  initialPage,
  PAGE_DAYS,
  parseUnit,
  restoreDay,
  weekLead,
  type Unit,
} from "@/lib/availability/view";
import {
  clipDraftToRange,
  decideDraft,
  draftStorageKey,
  estimateServerNow,
  formatRemaining,
  formatSeoulDateTime,
  nextDraft,
  parseDraft,
  parseSlotList,
  rangeClippedNotice,
  serializeDraft,
  settingsRange,
  submissionState,
  SUBMISSION_LABELS,
  toSlotStrings,
  type LocalDraft,
  type ServerMe,
} from "@/lib/availability/sync";
import { DayNav, dayText } from "./day-nav";
import { EveryoneGrid } from "./everyone-grid";
import { useNarrow } from "./media";
import { Check, MyGrid } from "./my-grid";
import { UnitPicker } from "./unit-picker";
import { Coachmarks, type CoachStep } from "./coachmarks";
import { createPortal } from "react-dom";
import { FloatingToast, ToastPill, useOfflineToast, useToast } from "@/components/common/toast";
import { usePersonView, useSideToggle, useSidebarSlot } from "@/components/result/sidebar-slot";
import {
  toSnapshot,
  withMe,
  type AvailabilityResponse,
  type Snapshot,
  type SubmitResponse,
} from "./snapshot";

// 가능 시간 입력 화면 (TIME-API-01·02, TIME-10-04, DECISION_CONFLICTS R-19)
// - 폴링은 SWR 주기 조회(5초). 탭이 숨겨지면 멈추고 돌아오면 바로 조회한다. 마감 뒤에도 계속한다
// - fetcher는 예외를 던지지 않는다. SWR은 에러 상태에서 주기 조회를 멈추므로, 실패도 결과 값으로 받아 분기한다
// - 응답은 onSuccess가 아니라 SWR data로 받는다. 같은 주소 요청(후보 화면의 "모두의 시간" 등)에 합류해 새로 그려져도
//   결과를 받아야 하기 때문이다. createIntake가 새 응답마다 정확히 한 번만 넘긴다(lib/availability/intake.ts)
// - 드래그·제출 중에는 조회를 멈추고, 그사이 도착한 응답은 드래그가 끝난 뒤 반영한다(제출 중 응답은 버린다)
// - 지난 칸·남은 시간은 serverTime + 받은 뒤 흐른 시간(단조 시계) 기준이다

const POLL_MS = 5000;
const CLOCK_TICK_MS = 15_000;
// 034 휴대폰 보기 (R-39)
// - 날짜 구간은 「내 시간」·「모두의 시간」이 함께 쓴다. 고르기 전에는 지나지 않은 첫 날이 있는 구간
// - 「내 시간」 표시 단위는 이 기기에 기억한다(약속과 관계없음). 보기 방식일 뿐이라 켜진 채 와도 스크롤·선택이 막히지 않는다
// - 날짜 머리글 하루 토글 뒤 약 3초 「되돌리기」 알림(손가락·포커스가 알림 위에 있는 동안은 닫지 않음)
const UNIT_KEY = "yaksok:grid-unit";
const UNDO_MS = 3000;

type DayUndo = { id: number; date: string; text: string; before: ReadonlySet<number> };

type Polled = { result: ApiResult<AvailabilityResponse>; startedAt: number; receivedAt: number };

async function fetchAvailability(path: string): Promise<Polled> {
  const startedAt = performance.now();
  const result = await callApi<AvailabilityResponse>(path);
  return { result, startedAt, receivedAt: performance.now() };
}

export function AvailabilityBoard({
  promiseId,
  me: myInfo,
  onRelink,
  initialTab = "mine",
  extraTab,
}: {
  promiseId: string;
  me: MyParticipation;
  onRelink: () => void;
  initialTab?: "mine" | "all"; // 탭의 첫 선택(약속행: 모든 화면 폭에서 탭 하나씩). 마감 뒤 "모두의 시간 보기"는 all
  // 마감 뒤(약속행): 탭을 「시간표 | 후보」로 바꾼다. panel은 늘 그려 두고(확정 창을 품는다) 탭이 고를 때만 보인다
  extraTab?: { label: string; hint?: ReactNode; panel: ReactNode };
}) {
  const path = `/api/v1/promises/${encodeURIComponent(promiseId)}/availability`;
  const storageKey = draftStorageKey(promiseId, myInfo.participantId);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [draft, setDraftState] = useState<LocalDraft | null>(() => {
    const raw = readStorage(storageKey);
    const parsed = parseDraft(raw);
    if (raw !== null && !parsed) removeStorage(storageKey);
    return parsed;
  });
  const [nowMs, setNowMs] = useState(0);
  const [tab, setTab] = useState<"mine" | "all" | "extra">(extraTab ? "all" : initialTab);
  const slot = useSidebarSlot(); // 시간 입력 화면 사이드바의 약속 요약 자리
  const sideToggle = useSideToggle(); // 휴대폰: 탭 줄 왼쪽 ☰(약속 정보 서랍)
  // 사이드바에서 고른 참여자(약속행): 나면 「내 시간」, 다른 사람이면 그 사람 시간(읽기 전용)
  const personView = usePersonView();
  const picked = personView?.person ?? null;
  const view: "mine" | "all" | "person" | "extra" =
    picked === null ? tab : picked === myInfo.participantId ? "mine" : "person";
  const pickTab = (next: "mine" | "all" | "extra") => {
    setTab(next);
    personView?.setPerson(null);
  };
  // 안내는 모두 잠깐 떴다가 저절로 사라지는 알림으로 (약속행). 주의 안내는 더 오래 보이고, 누르면 닫힌다
  const { toast, show: showToast, clear: clearToast } = useToast();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [offline, setOffline] = useState(false);
  useOfflineToast(offline, showToast);
  const narrow = useNarrow();
  const [unit, setUnitState] = useState<Unit>(() => parseUnit(readStorage(UNIT_KEY)));
  const [pageChoice, setPageChoice] = useState<number | null>(null);
  const [dayUndo, setDayUndo] = useState<DayUndo | null>(null);
  const [undoHeld, setUndoHeld] = useState(false);
  const [guide, setGuide] = useState(false); // 사용법 안내(약속행 코치마크)
  const undoSeq = useRef(0);

  // SWR 콜백·이벤트 처리기에서 최신 값을 읽기 위한 참조. 렌더 중에는 읽지 않는다
  const draftRef = useRef<LocalDraft | null>(draft);
  const draggingRef = useRef(false);
  const submittingRef = useRef(false);
  const pendingRef = useRef<{ snapshot: Snapshot; decideLocal: boolean } | null>(null);
  const lastWriteRef = useRef(0); // 제출 결과를 반영한 시각. 그 전에 시작한 조회 응답은 낡았다

  const setDraft = useCallback(
    (next: LocalDraft | null) => {
      draftRef.current = next;
      setDraftState(next);
      if (next) writeStorage(storageKey, serializeDraft(next));
      else removeStorage(storageKey);
    },
    [storageKey],
  );

  // 서버 응답 반영: 새 설정 범위 밖 칸을 로컬 입력에서 먼저 지우고(028), 버전을 비교한다 (TIME-10-04)
  // 범위가 줄어도 저장된 슬롯이 없던 참여자는 버전이 그대로라, 자르지 않으면 "선택 N칸"이 화면보다 많다
  // decideLocal이 false면 화면만 채운다 — 이 화면이 생기기 전에 시작된 요청의 응답이라 로컬 입력 판단에 쓰지 않는다
  const applyServer = useCallback(
    (next: Snapshot, decideLocal = true) => {
      const now = estimateServerNow(next.serverTimeMs, next.receivedAt, performance.now());
      if (!decideLocal) {
        setSnapshot(next);
        setNowMs(now);
        return;
      }
      let local = draftRef.current;
      let clipped = 0;
      if (local) {
        const result = clipDraftToRange(local, settingsRange(next.settings));
        if (result.removed > 0) {
          local = result.draft;
          clipped = result.removed;
          setDraft(local); // 저장소에도 반영한다
        }
      }
      const decision = decideDraft(local, next.me, next.status, now);
      if (decision.kind === "keep" && clipped > 0) {
        showToast(rangeClippedNotice(clipped), "info");
      }
      if (decision.kind === "drop") {
        setDraft(null);
        if (decision.reason === "changed") showToast(NOTICES.changedElsewhere, "attention");
        if (decision.reason === "closed") showToast(NOTICES.closedUnsaved, "attention");
      }
      setSnapshot(next);
      setNowMs(now);
    },
    [setDraft, showToast],
  );

  const { data: polled, mutate } = useSWR(path, fetchAvailability, {
    refreshInterval: POLL_MS,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    revalidateOnFocus: true,
    focusThrottleInterval: 1000,
    dedupingInterval: 1000,
    shouldRetryOnError: false,
    isPaused: () => draggingRef.current || submittingRef.current,
  });

  // 새 응답마다 한 번: 다시 그려지기만 하면(같은 data) 아무것도 하지 않는다. 기준 시각은 첫 렌더(SWR 첫 요청보다 앞)
  const [intake] = useState(() => createIntake<Polled>(performance.now()));
  useEffect(() => {
    const taken = intake(polled);
    if (!taken) return;
    const { result, startedAt, receivedAt } = taken.data;
    const outcome = decidePoll(result, {
      startedAt,
      lastWriteAt: lastWriteRef.current,
      dragging: draggingRef.current,
      submitting: submittingRef.current,
    });
    // 합류한 응답은 이 화면이 생기기 전 상태일 수 있다. 화면을 채운 뒤 새로 조회해 그 응답으로 판단한다
    if (taken.joined) void mutate();
    if (outcome.kind === "stale") return;
    if (outcome.kind === "relink") {
      onRelink();
      return;
    }
    if (outcome.kind === "keep_last") {
      // 마지막 성공 응답과 로컬 입력을 그대로 둔다
      setOffline(true);
      return;
    }
    setOffline(false);
    if (outcome.kind === "skip") return;
    const next = toSnapshot(outcome.data, receivedAt);
    if (outcome.kind === "defer") {
      pendingRef.current = { snapshot: next, decideLocal: !taken.joined };
      return;
    }
    applyServer(next, !taken.joined);
  }, [polled, intake, mutate, onRelink, applyServer]);

  // 지난 칸 판정용 서버 시각을 주기적으로 갱신한다
  useEffect(() => {
    if (!snapshot) return;
    const timer = window.setInterval(() => {
      setNowMs(estimateServerNow(snapshot.serverTimeMs, snapshot.receivedAt, performance.now()));
    }, CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, [snapshot]);

  const onDragActive = useCallback(
    (active: boolean) => {
      draggingRef.current = active;
      if (!active && pendingRef.current) {
        const pending = pendingRef.current;
        pendingRef.current = null;
        // 드래그 결과(onCommit)가 먼저 로컬 입력에 반영된 뒤 서버 응답을 비교한다
        queueMicrotask(() => applyServer(pending.snapshot, pending.decideLocal));
      }
    },
    [applyServer],
  );

  const serverSlots = snapshot?.me.slots;
  const selection = useMemo(() => new Set(draft?.slots ?? serverSlots ?? []), [draft, serverSlots]);

  const onCommit = useCallback(
    (next: Set<number>) => {
      if (!snapshot) return;
      setDraft(nextDraft(draftRef.current, next, snapshot.me));
      setSubmitError(null);
      setConfirmEmpty(false);
    },
    [snapshot, setDraft],
  );

  const revalidate = useCallback(() => void mutate(), [mutate]);

  const setUnit = useCallback((next: Unit) => {
    setUnitState(next);
    writeStorage(UNIT_KEY, String(next));
  }, []);

  useEffect(() => {
    if (!dayUndo || undoHeld) return;
    const timer = window.setTimeout(() => setDayUndo(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [dayUndo, undoHeld]);

  // 처음 들어온 사람(이 기기·이 참여자 기준)에게는 시간 입력 화면에서 사용법을 한 번 자동으로 띄운다(사용자 요청).
  // 「건너뛰기」·「시작하기」로 닫으면 봤다고 기억한다
  const guideKey = `yaksok:guide-seen:${myInfo.participantId}`;
  const [guideUnseen, setGuideUnseen] = useState(() => readStorage(guideKey) !== "1");
  const showGuide = guide || (guideUnseen && snapshot?.status === "collecting");

  if (!snapshot) {
    return (
      <p role="status" className="py-16 text-center text-sub">
        {offline
          ? "가능 시간을 불러오지 못했어요. 다시 연결되면 자동으로 불러와요."
          : "가능 시간을 불러오고 있어요…"}
      </p>
    );
  }

  const readOnly = snapshot.status !== "collecting";
  const dirty = draft !== null;
  const state = submissionState(snapshot.me.submitted, dirty);
  const futureCount = [...selection].filter((ms) => ms > nowMs).length;

  function applyMe(me: ServerMe) {
    lastWriteRef.current = performance.now();
    pendingRef.current = null;
    setSnapshot((current) => (current ? withMe(current, me) : current));
  }

  async function submit(confirmed: boolean) {
    if (!snapshot || readOnly || submittingRef.current) return;
    if (futureCount === 0 && !confirmed) {
      setSubmitError(null);
      setConfirmEmpty(true);
      return;
    }
    // 빈 제출 확인 창은 요청이 끝날 때까지 열어 두고(요청 중 닫기 막음) 결과를 받은 뒤 닫는다
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    clearToast();

    const baseVersion = draftRef.current?.baseVersion ?? snapshot.me.version;
    const result = await callApi<SubmitResponse>(
      `/api/v1/promises/${encodeURIComponent(promiseId)}/me/availability`,
      { method: "PUT", body: { baseVersion, slots: toSlotStrings(selection) } },
    );
    submittingRef.current = false;
    setSubmitting(false);

    const action = result.ok ? null : classifySubmitFailure(result);
    // 다시 시도할 수 있는 실패만 확인 창 안에 안내를 남긴다. 나머지는 창을 닫고 화면 안내로 보인다
    if (action?.kind !== "retry") setConfirmEmpty(false);

    if (result.ok) {
      applyMe({
        version: result.data.version,
        submitted: true,
        slots: parseSlotList(result.data.slots),
      });
      setDraft(null);
      // 제출하면 하루 선택 「되돌리기」는 끝낸다. 남아 있으면 같은 자리의 제출 알림(2.5초)이 가려져 안 보인다
      setDayUndo(null);
      // 빠진 칸이 있으면 꼭 읽어야 해서 닫을 때까지 남기고, 그냥 성공은 잠깐 뜨는 알림으로
      if (result.data.droppedSlotCount > 0) showToast(NOTICES.dropped, "attention");
      else showToast(NOTICES.submitted);
      return;
    }

    if (!action) return;
    switch (action.kind) {
      case "conflict":
        // 다시 조회하지 않고 details로 다시 그린다
        applyMe({ version: action.version, submitted: action.submitted, slots: action.slots });
        setDraft(null);
        showToast(NOTICES.conflict, "attention");
        return;
      case "refetch":
        setDraft(null);
        showToast(NOTICES.conflict, "attention");
        void mutate();
        return;
      case "closed":
        lastWriteRef.current = performance.now();
        setSnapshot((current) => (current ? { ...current, status: "closed" } : current));
        if (draftRef.current) showToast(NOTICES.closedUnsaved, "attention");
        setDraft(null);
        void mutate(); // 마감·확정 중 실제 상태를 받아 온다
        return;
      case "relink":
        onRelink();
        return;
      case "retry":
        setSubmitError(action.message);
        return;
    }
  }

  const { settings, grid } = snapshot;
  const pageIndex = pageChoice ?? initialPage(grid, nowMs);
  const lead = grid.days[0] ? weekLead(grid.days[0].date) : 0;
  const personName =
    view === "person"
      ? snapshot.participants.find((p) => p.participantId === picked)?.nickname
      : undefined;
  // 넓은 화면도 일~토 한 주씩 넘긴다(약속행, 사용자 요청). 이전에는 휴대폰만
  const page = dayPage(grid.days.length, pageIndex, PAGE_DAYS, lead);
  const nav = page && <DayNav grid={grid} page={pageIndex} onChange={setPageChoice} />;

  // 휴대폰 날짜 머리글: 하루 토글 + 되돌리기 알림
  function toggleDayWithUndo(day: number) {
    const slots = editableDaySlots(grid, day, nowMs);
    const before = new Set(slots.filter((ms) => selection.has(ms)));
    const next = toggleDay(selection, grid, day, nowMs);
    onCommit(next);
    undoSeq.current += 1;
    setUndoHeld(false);
    setDayUndo({
      id: undoSeq.current,
      date: grid.days[day].date,
      text: `${dayText(grid.days[day])} 전체 ${slots.every((ms) => next.has(ms)) ? "선택됨" : "해제됨"}`,
      before,
    });
  }

  function undoDay() {
    if (!dayUndo) return;
    const day = grid.days.findIndex((d) => d.date === dayUndo.date);
    if (day !== -1) onCommit(restoreDay(selection, grid, day, dayUndo.before, nowMs));
    setDayUndo(null);
  }

  const futureSlots = [...selection].filter((ms) => ms > nowMs);
  const status = STATUS_BADGE[snapshot.status] ?? STATUS_BADGE.collecting;

  // 약속 요약 카드. 사이드바 안(좁은 칸)에서는 제목 없이 「약속 요약」 이름표로, 제자리(마감 뒤 보기)에서는 제목과 함께
  const summary = (
    <section aria-label="약속 요약" className={`${PANEL_BOX} overflow-hidden`}>
      <div className={slot ? "p-4 @min-[40rem]:p-5" : "px-4 pt-4 pb-3.5 sm:px-7 sm:pt-6 sm:pb-5"}>
        <div className="flex items-center justify-between gap-2">
          {slot && <p className="text-sm font-bold">약속 요약</p>}
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        {!slot && (
          <h1 className="mt-2 text-xl leading-snug font-extrabold sm:mt-2.5 sm:text-2xl">
            {readOnly ? "모두가 가능한 시간을 확인해 보세요" : "가능한 시간을 골라 주세요"}
          </h1>
        )}
        <dl
          className={`mt-3 grid gap-2 tabular-nums ${slot ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}
        >
          <SummaryItem label="날짜">
            {formatDateRange(settings.dateRangeStart, settings.dateRangeEnd)}
          </SummaryItem>
          <SummaryItem label="약속 시간대">
            {settings.dailyStartTime}–{settings.dailyEndTime}
          </SummaryItem>
          <SummaryItem label="최소 소요 시간">
            {formatDuration(settings.durationMinutes)}
          </SummaryItem>
          <SummaryItem label="참여">{snapshot.total}명</SummaryItem>
        </dl>
      </div>
      <div
        className={`flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-dashed border-line py-3 text-sm ${
          slot ? "px-4 @min-[40rem]:px-5" : "px-4 sm:px-7"
        }`}
      >
        {snapshot.status === "collecting" ? (
          <>
            <span className="font-bold text-text tabular-nums">
              마감 {formatSeoulDateTime(snapshot.deadlineMs)}
            </span>
            {!slot && <Countdown snapshot={snapshot} onReached={revalidate} />}
          </>
        ) : (
          // 조기 마감(R-22)이면 설정 마감 시각이 아직 미래라 그 시각 대신 마감됐다는 사실만 보인다
          <span className="font-bold text-text">
            {snapshot.status === "confirmed" ? "응답 마감됨 · 확정된 약속이에요" : "응답 마감됨"}
          </span>
        )}
        {readOnly && (
          <Badge tone={snapshot.me.submitted ? "blue" : "muted"} className="sm:ml-auto">
            {snapshot.me.submitted ? "제출한 내용으로 마감" : "제출하지 않고 마감"}
          </Badge>
        )}
      </div>
      {readOnly && (
        <p className="border-t border-line bg-faint px-4 py-3 text-sm text-sub sm:px-7">
          더 이상 시간을 바꿀 수 없어요. 내가 제출한 시간과 모두의 시간은 계속 볼 수 있어요.
        </p>
      )}
    </section>
  );

  return (
    <div className={`mx-auto max-w-page ${readOnly ? "" : "pb-4"}`}>
      {/* 약속 요약 (약속행): 사이드바가 있으면(시간 입력 화면) 그 안으로 보내고, 여기엔 제목만 남긴다 */}
      {slot ? (
        <>
          {/* 사이드바로 보내지 않는 것: 제목과 마감까지 남은 시간 */}
          {/* 약속행: 휴대폰은 제목을 화면 낭독기에만 두고(탭이 바로 화면 머리), 마감까지는 탭 줄 오른쪽 */}
          {/* 마감·확정 뒤에는 위 패널(후보·결과)이 화면 제목이라 시간표 제목은 낭독기용으로만 둔다 */}
          {readOnly ? (
            <h2 className="sr-only">모두의 가능한 시간</h2>
          ) : (
            <div className="sr-only lg:not-sr-only lg:mb-4 lg:flex lg:items-center lg:justify-between lg:gap-3">
              <h1 className="text-2xl leading-snug font-extrabold">가능한 시간을 골라 주세요</h1>
            </div>
          )}
          {createPortal(SUBMISSION_LABELS[state], slot)}
        </>
      ) : (
        summary
      )}

      {/* 탭 줄: 휴대폰은 왼쪽에 ☰(약속 정보), 탭은 가운데 */}
      <div
        className={`grid items-center gap-2 lg:flex lg:items-end lg:justify-between ${sideToggle ? "grid-cols-[2.5rem_minmax(0,1fr)_2.5rem]" : "grid-cols-1"} ${slot ? "" : "mt-4"}`}
      >
        {sideToggle}
        <div
          role="tablist"
          data-coachmark="tabs"
          className="mx-auto grid h-10 w-full max-w-60 grid-cols-2 gap-0.5 rounded-xl bg-muted p-[3px] lg:mx-0 lg:flex lg:h-auto lg:w-auto lg:max-w-none lg:gap-1 lg:rounded-none lg:bg-transparent lg:p-0"
        >
          {(extraTab
            ? ([
                ["all", "시간표"],
                ["extra", extraTab.label],
              ] as const)
            : ([
                ["mine", "내 시간"],
                ["all", "모두의 시간"],
              ] as const)
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => pickTab(key)}
              // 넓은 화면: 시간표 카드 위에 붙은 폴더 탭 (사용자 선택 C)
              className={`rounded-[9px] text-sm lg:rounded-t-[14px] lg:rounded-b-none lg:px-7 lg:py-3 ${
                view === key
                  ? "bg-paper font-bold text-blue shadow-[0_1px_4px_rgb(36_48_71/0.10)] lg:shadow-none"
                  : "text-sub hover:text-text lg:bg-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* 후보 화면 안내 한 줄: 폰은 탭 아래 가운데, 넓은 화면은 폴더 탭 오른쪽 */}
        {extraTab?.hint && view === "all" && (
          <p className="col-span-full mt-1 text-center text-xs text-sub lg:mt-0 lg:pb-2.5 lg:text-left">
            {extraTab.hint}
          </p>
        )}
      </div>

      <div className={`lg:mt-0 ${extraTab?.hint && view === "all" ? "mt-3" : "mt-4"}`}>
        {extraTab && (
          <section className={`min-w-0 ${GRID_CARD} ${view === "extra" ? "" : "hidden"}`}>
            {extraTab.panel}
          </section>
        )}
        <section className={`min-w-0 ${GRID_CARD} ${view === "mine" ? "" : "hidden"}`}>
          {/* 약속행 「중간」 안: 제목은 바로 위 탭과 겹쳐 빼고, 설명은 한 줄만. 자세한 설명·색 견본은
              휴대폰에서 제출 바의 「?」(034). 넓은 화면은 한 줄 설명 오른쪽에 색 견본. 읽기 전용은 제출 바가 없어 견본을 그대로 보인다 */}
          <div
            className={`flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-sub ${readOnly ? "flex" : "hidden lg:flex"}`}
          >
            <div className="flex items-center gap-3">
              {/* 넓은 화면도 표시 단위를 고른다(약속행, 사용자 요청). 좁은 화면은 MyGrid 도구 줄에 있다 */}
              {!narrow && (
                <div data-coachmark="unit">
                  <UnitPicker unit={unit} onChange={setUnit} />
                </div>
              )}
              <p>
                {readOnly ? "제출한 시간이에요." : "끌어서 추가·해제 · 날짜를 누르면 하루 전체"}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">{narrow ? <CellKey /> : <LegendItems />}</div>
          </div>
          <div className={readOnly ? "mt-4" : "lg:mt-4"}>
            <MyGrid
              grid={grid}
              selection={selection}
              nowMs={nowMs}
              readOnly={readOnly}
              onCommit={onCommit}
              onDragActive={onDragActive}
              page={page}
              tools={narrow}
              unit={unit}
              onUnitChange={setUnit}
              onToggleDay={narrow ? toggleDayWithUndo : undefined}
              nav={nav}
              help={
                <button
                  type="button"
                  aria-label="사용법"
                  aria-haspopup="dialog"
                  onClick={() => setGuide(true)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-sub hover:bg-faint lg:hidden"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-[18px] items-center justify-center rounded-full border-[1.5px] border-current text-[11px] leading-none font-bold"
                  >
                    ?
                  </span>
                </button>
              }
            />
          </div>
        </section>

        <section
          className={`min-w-0 ${GRID_CARD} ${view === "all" || view === "person" ? "" : "hidden"}`}
        >
          {view === "person" ? (
            <div className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-bg px-3 py-2">
              <p className="min-w-0 truncate text-sm">
                <b>{personName ?? "참여자"}</b>
                <span className="text-sub"> 님의 시간 · 읽기 전용</span>
              </p>
              <button
                type="button"
                onClick={() => pickTab("all")}
                className="shrink-0 text-xs font-bold text-blue"
              >
                모두 보기
              </button>
            </div>
          ) : null}
          {/* 넓은 화면: 표시 단위 + 한 줄 설명 (좁은 화면은 아래 nav 밑 도구 줄) */}
          {!narrow && (
            <div className="mb-4 flex items-center gap-3 text-xs text-sub">
              <UnitPicker unit={unit} onChange={setUnit} />
              {view !== "person" && <p>제출한 시간만 보여요 · 진할수록 가능한 사람이 많아요</p>}
            </div>
          )}
          <div>
            {/* 휴대폰: 「내 시간」과 같은 표시 단위(드래그 버튼 없음, R-40) */}
            {nav}
            {narrow && (
              <div className="mb-3 border-b border-line pb-3">
                <UnitPicker unit={unit} onChange={setUnit} />
              </div>
            )}
            <EveryoneGrid
              grid={grid}
              page={page}
              unit={unit}
              nowMs={nowMs}
              participants={snapshot.participants}
              total={snapshot.total}
              only={view === "person" ? (picked ?? undefined) : undefined}
              settings={snapshot.settings}
              today={nowMs > 0 ? seoulDateOf(new Date(nowMs)) : null}
            />
          </div>
        </section>
      </div>

      {/* 읽기 전용(마감·확정)은 바닥 막대가 없어 화면 아래에 띄운다 */}
      {readOnly && <FloatingToast toast={toast} onClose={clearToast} />}
      {!readOnly && (
        <div
          // 폰: 시간표가 짧아(2시간 보기 등) 페이지 끝에 닿아도 바닥에 붙게, 아래 여백(시간표 pb-4 + 본문 pb-12 = 64px)만큼 내린다
          data-drag-dock
          className="sticky bottom-0 z-30 mt-4 -mx-4 -mb-16 rounded-t-[24px] bg-paper px-4 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgb(31_43_67/0.08)] sm:mx-0 sm:mb-0 sm:rounded-[24px] sm:px-5 sm:pb-3.5"
        >
          {toast && !dayUndo && (
            <div className="pointer-events-none absolute inset-x-0 bottom-full flex justify-center px-4 pb-2">
              <ToastPill key={toast.id} toast={toast} onClose={clearToast} />
            </div>
          )}
          {dayUndo && (
            <div className="pointer-events-none absolute inset-x-0 bottom-full flex justify-center px-4 pb-2">
              <div
                key={dayUndo.id}
                role="status"
                onPointerEnter={() => setUndoHeld(true)}
                onPointerLeave={() => setUndoHeld(false)}
                onFocus={() => setUndoHeld(true)}
                onBlur={() => setUndoHeld(false)}
                className="pointer-events-auto flex items-center gap-2 rounded-field bg-text px-4 py-2 text-sm text-white shadow-lg"
              >
                <span>{dayUndo.text}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={undoDay}
                  className="font-bold text-blue-soft underline underline-offset-2"
                >
                  되돌리기
                </button>
              </div>
            </div>
          )}
          {/* 약속행 제출 바: 위 한 줄(상태 · 고른 시간 ······ 마감까지), 아래 꽉 찬 제출 버튼. 넓은 화면은 한 줄 */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3 text-xs">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${STATE_DOT[state]}`}
                />
                <p className="shrink-0 font-bold text-text">{SUBMISSION_LABELS[state]}</p>
                {/* 좁은 화면(lg 미만)은 짧은 문구를 한 줄로 보이고, 화면 낭독기는 늘 전체 문구를 읽는다(034) */}
                <p
                  className="min-w-0 truncate whitespace-nowrap text-sub"
                  data-selected-slots={futureSlots.length}
                >
                  <span className="sr-only">{formatSelectionSummary(futureSlots)}</span>
                </p>
              </div>
              {snapshot.status === "collecting" && (
                <p className="flex shrink-0 items-baseline gap-1 whitespace-nowrap">
                  <span className="text-sub">마감까지</span>
                  <Countdown snapshot={snapshot} onReached={revalidate} plain />
                </p>
              )}
            </div>
            <div data-coachmark="submit" className="sm:w-60 sm:shrink-0">
              {/* 제출한 뒤: 바꾼 게 없으면 연파랑 버튼(급하지 않음), 고친 게 있으면 진한 파랑(다시 내야 함). 둘 다 ↻ + 「다시 제출」 */}
              <Button
                className={`h-12 gap-1.5 rounded-2xl text-[15px] ${
                  state === "submitted"
                    ? "!bg-blue-soft !text-blue hover:!bg-blue-line/40 active:!bg-blue-line/50"
                    : ""
                }`}
                disabled={submitting}
                onClick={() => void submit(false)}
              >
                {submitting && !confirmEmpty ? (
                  "제출 중…"
                ) : snapshot.me.submitted ? (
                  <>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      className="size-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M16 10a6 6 0 1 1-1.8-4.3" />
                      <path d="M16 3.5v3.2h-3.2" />
                    </svg>
                    다시 제출
                  </>
                ) : (
                  "가능 시간 제출"
                )}
              </Button>
            </div>
          </div>
          {submitError && !confirmEmpty && (
            <Notice tone="error" role="alert" className="mt-2">
              {submitError} 고른 시간은 그대로 남아 있어요.
            </Notice>
          )}
        </div>
      )}

      {showGuide && (
        <Coachmarks
          steps={GUIDE_STEPS}
          onClose={() => {
            setGuide(false);
            setGuideUnseen(false);
            writeStorage(guideKey, "1");
          }}
        />
      )}

      <ConfirmDialog
        open={confirmEmpty}
        title="가능한 시간이 없다고 제출할까요?"
        confirmLabel="가능 시간 없음으로 제출"
        busyLabel="제출 중…"
        cancelLabel="시간 선택으로"
        busy={submitting}
        error={submitError}
        onConfirm={() => void submit(true)}
        onClose={() => {
          setConfirmEmpty(false);
          setSubmitError(null);
        }}
      >
        <p>고른 시간이 없어요. 이대로 제출하면 모든 시간이 불가능으로 제출돼요.</p>
      </ConfirmDialog>
    </div>
  );
}

// 약속 요약 한 칸: 작은 이름표 + 굵은 값
function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-field bg-bg px-3 py-2.5">
      <dt className="text-[11px] text-sub">{label}</dt>
      <dd className="mt-0.5 truncate text-[15px] font-bold">{children}</dd>
    </div>
  );
}

// 약속 상태 배지 (Figma Badge: 조율 중·응답 마감·약속 확정)
const STATUS_BADGE: Record<string, { label: string; tone: "blue" | "muted" }> = {
  collecting: { label: "조율 중", tone: "blue" },
  closed: { label: "응답 마감", tone: "muted" },
  confirmed: { label: "약속 확정", tone: "blue" },
};

// 제출 상태 점 색: 제출 전 회색, 입력·수정 중 주황(#f2a33a), 제출됨 파랑
const STATE_DOT: Record<keyof typeof SUBMISSION_LABELS, string> = {
  not_submitted: "bg-sub/50",
  editing: "bg-[#f2a33a]",
  submitted: "bg-blue",
  editing_resubmit: "bg-[#f2a33a]",
};

// 사용법 안내 단계(약속행 코치마크를 zeus 기능에 맞춤). 대상이 화면에 없으면 그 단계는 건너뛴다
const GUIDE_STEPS: CoachStep[] = [
  {
    target: "mode",
    title: "드래그로 한번에 선택",
    description: "켜면 드래그로 여러 칸 한 번에 선택",
  },
  {
    target: "grid",
    title: "가능한 시간을 칠해 주세요",
    description: "탭해서 선택, 한 번 더 탭하면 해제",
    extra: (
      <div className="[&>div]:flex-wrap [&>div]:gap-y-2">
        <CellKey />
      </div>
    ),
  },
  {
    // 사용법이 화면에서 처음 찾은(고를 수 있는 첫) 날짜 머리를 가리킨다
    target: "day",
    title: "날짜로 하루 전체 선택",
    description: "날짜를 탭하면 그날 전체 선택, 한 번 더 탭하면 해제",
  },
  {
    target: "unit",
    title: "칸 크기를 정해요",
    description: "30분·1시간·2시간 단위로 변경",
  },
  {
    target: "tabs",
    title: "겹치는 시간은 ‘모두의 시간’에서",
    description: "진할수록 많이 겹침 · 탭해서 멤버 확인",
  },
  {
    target: "submit",
    title: "마지막으로 ‘가능 시간 제출’",
    description: "입력 후 '제출'을 눌러야 반영돼요",
  },
];

// 시간표 카드(약속행): 테두리 없이 크게 둥근 흰 카드 + 옅은 그림자. 휴대폰은 좌우로 8px씩 넓혀 시간표 가로를 키운다
const GRID_CARD =
  "-mx-2 rounded-[24px] bg-paper px-2.5 py-5 shadow-[0_2px_16px_rgb(31_43_67/0.06)] min-[400px]:px-4 sm:mx-0 sm:rounded-[28px] sm:p-6 lg:rounded-tl-none";

// 넓은 화면 칸 색 범례(데스크톱 그대로, 가능 칸에 체크만 더함)
function LegendItems() {
  return (
    <>
      <Legend className="border border-blue-line bg-blue-soft text-blue" label="가능">
        <Check className="h-2.5 w-2.5" />
      </Legend>
      <Legend className="border border-line bg-paper" label="불가능" />
      <Legend className="bg-muted text-sub" label="지난 시간" />
    </>
  );
}

// 휴대폰 칸 모양 네 가지: 작은 견본 + 짧은 이름 한 줄(실기기 확인 뒤 단순화, 034)
function CellKey() {
  return (
    <div data-cell-key className="flex flex-nowrap items-center gap-3 text-xs text-sub">
      <Legend className="border border-blue-line bg-blue-soft text-blue" label="선택">
        <Check className="h-2.5 w-2.5" />
      </Legend>
      {/* 일부: 시간표의 일부 선택 칸처럼 점선 테두리 */}
      <Legend className="border border-dashed border-blue-line bg-paper" label="일부" />
      <Legend className="bg-muted text-[0.625rem] leading-none text-sub" label="지난 시간">
        —
      </Legend>
      <Legend className="border border-line bg-paper" label="선택 안 함" />
    </div>
  );
}

function Legend({
  className,
  label,
  children,
}: {
  className: string;
  label: string;
  children?: ReactNode;
}) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span
        aria-hidden="true"
        className={`flex h-3.5 min-w-3.5 items-center justify-center rounded-xs ${className}`}
      >
        {children}
      </span>
      {label}
    </span>
  );
}

// 마감까지 남은 시간. 서버 시각 기준이며 0이 되면 한 번 다시 조회해 서버 판정을 받는다
function Countdown({
  snapshot,
  onReached,
  prefix = "",
  plain = false,
}: {
  snapshot: Snapshot;
  onReached: () => void;
  prefix?: string; // 제목 옆에 따로 둘 때 「마감까지 」
  plain?: boolean; // 약속행 탭 줄: 배지 없이 파란 굵은 글자
}) {
  const [remaining, setRemaining] = useState<number | null>(null);
  const reachedRef = useRef(false);

  useEffect(() => {
    reachedRef.current = false;
    const update = () => {
      const now = estimateServerNow(snapshot.serverTimeMs, snapshot.receivedAt, performance.now());
      const left = snapshot.deadlineMs - now;
      setRemaining(left);
      if (left <= 0 && !reachedRef.current) {
        reachedRef.current = true;
        onReached();
      }
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [snapshot, onReached]);

  if (remaining === null) return null;
  const text = formatRemaining(remaining);
  if (plain) {
    return (
      <span
        className={`text-xs font-bold tabular-nums ${
          remaining <= 24 * 60 * 60 * 1000 ? "text-danger" : "text-blue" // 하루 이하로 남으면 빨강
        }`}
      >
        {text ? text.replace(/ 남음$/, "") : "확인 중…"}
      </span>
    );
  }
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
        remaining < 60 * 60 * 1000 ? "bg-danger/10 text-danger" : "bg-blue-soft text-ink"
      }`}
    >
      {text ? prefix + text : "마감 시간이 됐어요. 확인 중…"}
    </span>
  );
}
