"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import useSWR from "swr";
import { AvailabilityBoard } from "@/components/availability/availability-board";
import { useHeaderIdentity } from "@/components/common/identity";
import { Button } from "@/components/common/ui";
import { FloatingToast, useOfflineToast, useToast } from "@/components/common/toast";
import { callApi, type MyParticipation } from "@/components/create-promise/api";
import { SessionPanel } from "@/components/leave/leave-panel";
import { HostMenu } from "@/components/manage/host-menu";
import { ParticipantListPanel } from "@/components/manage/participant-list";
import { InviteCopy } from "./invite-copy";
import { createIntake } from "@/lib/availability/intake";
import { decidePoll } from "@/lib/availability/poll";
import { classifyListFailure, type ManageAction } from "@/lib/manage/failure";
import type { PromiseSettings } from "@/lib/manage/settings-form";
import { pollDelay } from "@/lib/result/poll-delay";
import type { RoomAction } from "@/lib/result/failure";
import type { LeaveSituation } from "@/lib/leave/confirm";
import {
  canManage,
  decideRoomView,
  PROMOTED_NOTICE,
  roleChanged,
  type RoomDetail,
} from "@/lib/result/view";
import { CandidatesPanel } from "./candidates-panel";
import {
  fetchTimed,
  promisePath,
  type ParticipantList,
  type PromiseDetail,
  type Timed,
} from "./api-types";
import { ResultPanel } from "./result-panel";
import { JourneyProgress } from "@/components/common/journey";
import { RoomSidebarLayout } from "./room-sidebar";
import { ScheduleCard } from "./schedule-card";
import {
  ConfirmPickContext,
  PersonViewContext,
  SidebarSlotContext,
  SideToggleContext,
  useSideToggle,
  type GridConfirmPick,
} from "./sidebar-slot";

// 참여 뒤 화면 (018). 상태 조회(STATE-API-01)를 SWR로 5초 폴링해 시간 입력·후보·결과 화면을 고른다
// - 방장이 마감·확정하면 다른 참여자 화면도 다음 폴링에서 바뀐다
// - 탭이 숨겨지면 멈추고 돌아오면 바로 조회한다. 일시 실패는 마지막 성공 값을 유지한다(012와 같은 방식, R-19)
// - 응답은 onSuccess가 아니라 SWR data로 받는다. 다시 그려진 이 화면이 같은 주소의 진행 중인 요청(앞 화면이 시작)에 합류해도
//   결과를 받아야 한다. createIntake가 새 응답마다 정확히 한 번만 넘긴다(lib/availability/intake.ts)
// - 버튼 표시는 /me의 role·permissions. /me의 deadlinePassed는 쓰지 않는다(조기 마감에서 false)
// - 027: 화면 위쪽에 방장 메뉴(마감·설정 변경·재조율·취소)와 참여자 명단(MEMBER-API-06, 같은 간격 폴링)을 둔다
// - 028: 화면 아래쪽에 로그아웃·약속 나가기. 명단 폴링에서 내 역할이 /me와 달라지면(자동 승계) /me를 다시 불러
//   후임 방장 화면에 방장 메뉴를 띄운다(/me를 따로 폴링하지 않는다 — R-34)

const POLL_MS = 5000;
const FORBIDDEN_NOTICE = "방장만 사용할 수 있는 기능이에요. 최신 화면으로 업데이트했어요";

export function PromiseRoom({
  promiseId,
  inviteToken,
  me: initialMe,
  onRelink: onRelinkProp,
  onExit,
}: {
  promiseId: string;
  inviteToken: string;
  me: MyParticipation;
  onRelink: () => void;
  // 나가기·로그아웃 완료: 상위가 이 약속의 저장값을 지우고 링크를 다시 조회한다
  onExit: (notice: string, mode: "register" | "login") => void;
}) {
  const [me, setMe] = useState(initialMe);
  // 사이드바 「내 참여 정보」의 제출 상태 자리(시간표가 채운다)
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null);
  // 사이드바 참여자 누르기 → 시간표가 그 사람의 시간(읽기 전용)을 보여 준다(약속행)
  const [person, setPerson] = useState<string | null>(null);
  const personView = useMemo(() => ({ person, setPerson }), [person]);
  // 헤더의 "닉네임 · 역할"(029 G-2). 자동 승계로 /me가 바뀌면 같이 바뀐다
  useHeaderIdentity({ nickname: me.nickname, role: me.role });
  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [settings, setSettings] = useState<PromiseSettings | null>(null);
  // 저장·권한·연결 안내는 잠깐 떴다가 저절로 사라지는 알림으로 (약속행)
  const { toast, show: showToast, clear: clearToast } = useToast();
  const [offline, setOffline] = useState(false);
  const [showEveryone, setShowEveryone] = useState(false);
  // 시간표 ★ 칸에서 방장이 고른 후보 → 후보 패널이 확정 창을 연다
  const [gridPick, setGridPick] = useState<(GridConfirmPick & { n: number }) | null>(null);
  const pickFromGrid = useCallback(
    (pick: GridConfirmPick) => setGridPick((prev) => ({ ...pick, n: (prev?.n ?? 0) + 1 })),
    [],
  );
  // 마감·확정 결과를 반영한 시각. 그보다 먼저 시작한 폴링 응답은 낡았으므로 버린다
  const lastWriteRef = useRef(0);
  // 상위가 렌더마다 새 함수를 넘겨도 하위 효과가 다시 돌지 않게 하고, 링크 재조회는 한 번만 부른다
  const onRelinkRef = useRef(onRelinkProp);
  const relinkedRef = useRef(false);
  useEffect(() => {
    // 상위가 다시 그려졌다 = 앞선 링크 재조회가 끝났다. 다음 재조회를 다시 허용한다
    onRelinkRef.current = onRelinkProp;
    relinkedRef.current = false;
  }, [onRelinkProp]);
  const onRelink = useCallback(() => {
    if (relinkedRef.current) return;
    relinkedRef.current = true;
    onRelinkRef.current();
  }, []);

  const { data: polledDetail, mutate } = useSWR(promisePath(promiseId), fetchTimed<PromiseDetail>, {
    refreshInterval: (latest?: Timed<PromiseDetail>) =>
      latest ? pollDelay(latest.receivedAt - latest.startedAt, POLL_MS) : POLL_MS,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    revalidateOnFocus: true,
    focusThrottleInterval: 1000,
    dedupingInterval: 1000,
    shouldRetryOnError: false,
  });

  // 참여자 명단. 상태 조회와 같은 간격으로 다시 조회한다(탭 숨김 중지). 일시 실패는 마지막 명단을 유지한다
  const { data: polledList, mutate: mutateList } = useSWR(
    promisePath(promiseId, "/participants"),
    fetchTimed<ParticipantList>,
    {
      refreshInterval: (latest?: Timed<ParticipantList>) =>
        latest ? pollDelay(latest.receivedAt - latest.startedAt, POLL_MS) : POLL_MS,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
      revalidateOnFocus: true,
      focusThrottleInterval: 1000,
      dedupingInterval: 1000,
      shouldRetryOnError: false,
    },
  );

  // 새 응답마다 한 번씩 처리한다. 합류한 응답(이 화면이 생기기 전에 시작한 요청)은 반영한 뒤 새로 조회한다
  const [takeDetail] = useState(() => createIntake<Timed<PromiseDetail>>(performance.now()));
  const [takeList] = useState(() => createIntake<Timed<ParticipantList>>(performance.now()));

  useEffect(() => {
    const taken = takeDetail(polledDetail);
    if (!taken) return;
    if (taken.joined) void mutate();
    const { result, startedAt } = taken.data;
    const outcome = decidePoll(result, {
      startedAt,
      lastWriteAt: lastWriteRef.current,
      dragging: false,
      submitting: false,
    });
    if (outcome.kind === "stale") return;
    if (outcome.kind === "relink") {
      onRelink();
      return;
    }
    if (outcome.kind === "keep_last") {
      setOffline(true);
      return;
    }
    setOffline(false);
    if (outcome.kind === "apply" || outcome.kind === "defer") {
      setDetail({
        promiseStatus: outcome.data.promiseStatus,
        currentConfirmation: outcome.data.currentConfirmation,
      });
      setSettings(outcome.data.settings);
    }
  }, [polledDetail, takeDetail, mutate, onRelink]);

  // 명단 화면 값: 새 data가 올 때마다 렌더 중에 한 번 반영한다(React의 "이전 값과 비교해 상태 조정" 방식).
  // 성공이면 그 명단, 일시 실패면 마지막 명단을 두고 불안정 표시. 링크 재조회 같은 부수 효과는 아래 효과에서 한다
  const [listSeen, setListSeen] = useState<Timed<ParticipantList> | undefined>(undefined);
  const [list, setList] = useState<ParticipantList | null>(null);
  const [listUnstable, setListUnstable] = useState(false);
  if (polledList !== listSeen) {
    setListSeen(polledList);
    const listResult = polledList?.result;
    if (listResult?.ok) {
      setList(listResult.data);
      setListUnstable(false);
    } else if (listResult && classifyListFailure(listResult).kind !== "relink") {
      setListUnstable(true);
    }
  }

  useEffect(() => {
    const taken = takeList(polledList);
    if (!taken) return;
    if (taken.joined) void mutateList();
    const { result } = taken.data;
    if (!result.ok && classifyListFailure(result).kind === "relink") onRelink();
  }, [polledList, takeList, mutateList, onRelink]);

  // 자동 승계(MEMBER-12-03) 반영: 명단의 내 역할이 /me와 다르면 /me를 한 번 다시 부른다
  // 명단이 이미 5초마다 오므로 요청을 늘리지 않는다. 같은 요청이 겹치지 않게 막는다
  const roleCheckRef = useRef(false);
  useEffect(() => {
    if (!list || roleCheckRef.current || !roleChanged(me, list.participants)) return;
    roleCheckRef.current = true;
    const wasHost = me.role === "host";
    void (async () => {
      const result = await callApi<MyParticipation>(promisePath(promiseId, "/me"));
      roleCheckRef.current = false;
      if (result.ok) {
        if (!wasHost && result.data.role === "host") showToast(PROMOTED_NOTICE);
        setMe(result.data);
        return;
      }
      // /me 실패 분기는 명단 조회와 같다(401·취소·약속 없음·다른 약속 세션 → 링크 재조회, 그 외 다음 명단에서 다시)
      if (classifyListFailure(result).kind === "relink") onRelink();
    })();
  }, [list, me, promiseId, onRelink, showToast]);

  // 나가기 확인 문구: 방장은 명단을 새로 조회해 승계 대상을 고른다. 실패하면 마지막 명단(없으면 일반 문구)
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  }, [list]);
  const resolveLeaveSituation = useCallback(async (): Promise<LeaveSituation> => {
    if (me.role !== "host") return { kind: "joined", role: "member", participants: null };
    const fresh = await callApi<ParticipantList>(promisePath(promiseId, "/participants"));
    const rows = fresh.ok ? fresh.data.participants : (listRef.current?.participants ?? null);
    return { kind: "joined", role: "host", participants: rows };
  }, [me.role, promiseId]);

  const refetchStatus = useCallback(() => {
    lastWriteRef.current = performance.now();
    void mutate();
  }, [mutate]);

  const refetchMe = useCallback(async () => {
    const result = await callApi<MyParticipation>(promisePath(promiseId, "/me"));
    if (!result.ok) {
      onRelink();
      return;
    }
    setMe(result.data);
    showToast(FORBIDDEN_NOTICE, "attention");
    refetchStatus();
  }, [promiseId, onRelink, refetchStatus, showToast]);

  const onAction = useCallback(
    (action: RoomAction) => {
      switch (action.kind) {
        case "refetch_status":
          refetchStatus();
          return;
        case "refetch_me":
          void refetchMe();
          return;
        case "relink":
          onRelink();
          return;
        default:
          // retry·refetch_candidates는 각 패널이 처리한다
          return;
      }
    },
    [refetchStatus, refetchMe, onRelink],
  );

  // 방장 관리(027) 실패·결과 처리. 입력란 안내·다시 시도는 각 패널이 처리한다
  const onManage = useCallback(
    (action: ManageAction) => {
      switch (action.kind) {
        case "done":
          // 취소 성공(또는 이미 취소됨). 링크 재조회로 취소 안내에 간다
          onRelink();
          return;
        case "refetch":
          showToast(action.notice, "attention");
          refetchStatus();
          void mutateList();
          return;
        case "field":
          if (action.refetch === "status") refetchStatus();
          if (action.refetch === "list") void mutateList();
          return;
        case "refetch_me":
          void refetchMe();
          return;
        case "relink":
          onRelink();
          return;
        default:
          return;
      }
    },
    [onRelink, refetchStatus, mutateList, refetchMe, showToast],
  );

  // 설정 변경·재조율 200. 재조율은 서버가 collecting을 돌려줬으므로 바로 시간 입력 화면으로 바꾸고 상태 조회로 맞춘다
  const onSaved = useCallback(
    (message: string, promiseStatus: string) => {
      showToast(message);
      lastWriteRef.current = performance.now();
      setDetail((current) =>
        current && promiseStatus === "collecting"
          ? { ...current, promiseStatus, currentConfirmation: null }
          : current,
      );
      void mutate();
      void mutateList();
    },
    [mutate, mutateList, showToast],
  );

  // 내보내기 200(이미 내보낸 대상 포함): 명단과 상태를 다시 조회한다
  const onRemoved = useCallback(() => {
    void mutateList();
    refetchStatus();
  }, [mutateList, refetchStatus]);

  // 마감 200: 서버가 closed를 돌려줬으므로 바로 후보 화면으로 바꾸고, 상태 조회로 맞춘다
  const onClosed = useCallback(() => {
    lastWriteRef.current = performance.now();
    setDetail((current) =>
      current ? { ...current, promiseStatus: "closed", currentConfirmation: null } : current,
    );
    void mutate();
  }, [mutate]);

  const view = decideRoomView(detail, me);

  useEffect(() => {
    if (view.kind === "relink") onRelink();
  }, [view.kind, onRelink]);

  // 시간 입력 화면은 시간표가 연결 안내를 직접 띄운다(같은 안내 두 번 방지). 바닥 막대가 있어 그 위로 올린다
  useOfflineToast(view.kind === "input" ? false : offline, showToast);
  const banner = (
    <FloatingToast toast={toast} onClose={clearToast} lifted={view.kind === "input"} />
  );

  // 화면 위쪽: 방장 메뉴(현재 방장만) → 참여자 명단(모두). 내보내기는 방장·모집 중(마감 전)만
  const manager = canManage(me);
  // 약속행 진행 단계: 시간 입력 = 모집, 후보 = 마감, 결과 = 확정 (화면 분기는 그대로, 보여 주기만)
  const stage = view.kind === "result" ? 3 : view.kind === "candidates" ? 2 : 1;
  const journey = (
    // 넓은 화면(사이드바)은 진행 단계를 사이드바 맨 위 카드로 옮긴다(사용자 선택 C). 여기는 좁은 화면만
    <div className="mx-auto mb-6 max-w-card lg:hidden">
      <JourneyProgress stage={stage} />
    </div>
  );
  // 약속행 사이드바: 약속 일정(+방장 메뉴)·명단·내 참여를 옆(좁은 화면은 ☰ 서랍)으로 모은다.
  // 모집·마감·확정 모두 같은 틀을 쓰고 본문만 바뀐다
  const room = (statusLabel: string, main: ReactNode) => (
    <>
      {journey}
      <PersonViewContext.Provider value={personView}>
        <RoomSidebarLayout
          subtitle={`${me.nickname} · ${me.role === "host" ? "방장" : "참여자"}`}
          side={
            <>
              <div className="hidden rounded-card border border-line/50 bg-paper px-2 pt-4 pb-3 shadow-card lg:block">
                <JourneyProgress stage={stage} />
              </div>
              {settings && (
                <ScheduleCard settings={settings} statusLabel={statusLabel}>
                  {manager && detail && (
                    <HostMenu
                      embedded
                      promiseId={promiseId}
                      promiseStatus={detail.promiseStatus}
                      settings={settings}
                      activeCount={list?.currentParticipantCount ?? 0}
                      onClosed={onClosed}
                      onRoomAction={onAction}
                      onManageAction={onManage}
                      onSaved={onSaved}
                    />
                  )}
                </ScheduleCard>
              )}
              {stage === 1 && <InviteCopy inviteToken={inviteToken} />}
              <ParticipantListPanel
                side
                promiseId={promiseId}
                list={list}
                unstable={listUnstable}
                canRemove={manager && view.kind === "input"}
                onRemoved={onRemoved}
                onAction={onManage}
              />
              <SessionPanel
                promiseId={promiseId}
                resolveLeaveSituation={resolveLeaveSituation}
                onExit={onExit}
                onRelink={onRelink}
                side={{
                  nickname: me.nickname,
                  roleLabel: me.role === "host" ? "방장" : "참여자",
                  status: <span ref={setStatusSlot} />,
                }}
              />
            </>
          }
        >
          {banner}
          <SidebarSlotContext.Provider value={statusSlot}>{main}</SidebarSlotContext.Provider>
        </RoomSidebarLayout>
      </PersonViewContext.Provider>
    </>
  );

  switch (view.kind) {
    case "loading":
    case "relink":
      return (
        <p role="status" className="py-16 text-center text-sub">
          {offline
            ? "약속 정보를 불러오지 못했어요. 다시 연결되면 자동으로 불러와요."
            : "약속 정보를 불러오고 있어요…"}
        </p>
      );
    case "input":
      return room(
        "조율 중",
        <AvailabilityBoard promiseId={promiseId} me={me} onRelink={onRelink} />,
      );
    case "candidates":
      // 마감 뒤(약속행): 시간표가 먼저, 후보 목록은 옆 탭. 방장은 ★ 칸 말풍선에서 바로 확정
      return room(
        "마감",
        <ConfirmPickContext.Provider value={view.canConfirm ? pickFromGrid : null}>
          <AvailabilityBoard
            promiseId={promiseId}
            me={me}
            onRelink={onRelink}
            extraTab={{
              label: "후보 목록",
              hint: view.canConfirm
                ? "원하는 시간대를 탭해 확정"
                : "★ 추천 후보 5개 · 방장이 확정할 때까지 기다려 주세요",
              panel: (
                <CandidatesPanel
                  promiseId={promiseId}
                  canConfirm={view.canConfirm}
                  onConfirmed={refetchStatus}
                  onAction={onAction}
                  request={gridPick}
                />
              ),
            }}
          />
        </ConfirmPickContext.Provider>,
      );
    case "result":
      return room(
        "확정",
        <>
          {/* 휴대폰 ☰(약속 정보 서랍): 결과 화면은 시간표가 접혀 있어 탭 줄 대신 여기 둔다 */}
          <SideToggleRow />
          <ResultPanel
            promiseId={promiseId}
            confirmation={view.confirmation}
            showHostWarning={view.showHostWarning}
            inviteToken={inviteToken}
          />
          <Everyone
            open={showEveryone}
            onToggle={() => setShowEveryone((v) => !v)}
            promiseId={promiseId}
            me={me}
            onRelink={onRelink}
          />
        </>,
      );
  }
}

function SideToggleRow() {
  const toggle = useSideToggle();
  return toggle ? <div className="mb-3">{toggle}</div> : null;
}

// closed·confirmed에서 기존 그리드를 읽기 전용으로 본다. 보드가 TIME-API-02의 closed·confirmed를 보고 입력을 막는다
function Everyone({
  open,
  onToggle,
  promiseId,
  me,
  onRelink,
}: {
  open: boolean;
  onToggle: () => void;
  promiseId: string;
  me: MyParticipation;
  onRelink: () => void;
}) {
  return (
    <div className="mx-auto mt-4 max-w-page">
      <div className="mx-auto max-w-xs">
        <Button variant="secondary" aria-expanded={open} onClick={onToggle}>
          {open ? "모두의 시간 접기" : "모두의 시간 보기"}
        </Button>
      </div>
      {open && (
        <div className="mt-4">
          {/* ☰는 결과 화면 위(SideToggleRow)에 이미 있어 시간표 탭 줄에는 두지 않는다 */}
          <SideToggleContext.Provider value={null}>
            <AvailabilityBoard promiseId={promiseId} me={me} onRelink={onRelink} initialTab="all" />
          </SideToggleContext.Provider>
        </div>
      )}
    </div>
  );
}
