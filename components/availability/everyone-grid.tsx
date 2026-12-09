"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimalAvatar } from "@/components/common/animal-avatar";
import { cellMs, slotRangeLabel, type Grid } from "@/lib/availability/grid";
import { groupRangeLabel, groupRows, type DayPage, type Unit } from "@/lib/availability/view";
import { useConfirmPick } from "@/components/result/sidebar-slot";
import { toSeoulIsoString } from "@/lib/time/seoul";
import {
  candidateSlots,
  candidateSpanAt,
  groupPeople,
  HEAT_LEVELS,
  heatLevel,
  maxAvailable,
  peopleBySlot,
  rangesText,
  samePeople,
  type GroupPeople,
  type HeatParticipant,
} from "@/lib/availability/heat";
import { DayHeaderText, GridFrame } from "./grid-frame";
import { Check } from "./my-grid";
import { GROUP_ROW_CLASS, groupFrameRows } from "./unit-picker";

// 모두의 가능 시간 (TIME-API-02, 읽기 전용). 제출값만 센다 — 내 미제출 입력은 들어가지 않는다 (TIME-10-02)
// 색 농도 = 칸별 가능 인원 / 전체 참여자 (TIME-12-02). 칸을 누르면 가능한 사람 이름을 보여 준다(이름·방장 표시만, R-29)
// 034 휴대폰: 「내 시간」과 같은 7일 구간(page)·같은 표시 단위(unit)로 그린다(R-40).
//   1시간·2시간 칸의 숫자·색 = 그 시간 내내(묶은 지나지 않은 30분 칸 모두) 가능한 사람 수, 전부 지났으면 「—」.
//   칸을 누르면 그 칸 옆에 말풍선으로 가능한 사람(동물 아이콘 + 이름)을 보여 준다(약속행) —
//   묶은 칸은 「내내 가능」과 「일부만 가능(가능한 시간)」을 나눠 보여 준다.
//   위·아래로 이웃한 칸의 가능한 사람이 똑같으면 한 덩어리로 이어 그리고 숫자는 맨 위에 한 번만(약속행)
//   30분 칸은 지금과 같다(지난 칸도 인원 표시). 「현재 최대 N명 가능」은 단위·구간과 관계없이 30분 칸 전체 기준

// 029 17-1: Figma TimeSlot Heat1~4(#eef2f8·#e6edff·#4063d8·#294baf). 0명은 칩 없음. 3·4단계는 흰 글자
// 약속행 히트맵 0~4단계 (app/globals.css --color-heat-*)
const HEAT_CLASS = ["bg-heat-0", "bg-heat-1", "bg-heat-2", "bg-heat-3", "bg-heat-4"];

const SLOT_MS = 30 * 60_000;
// ★는 상위 5개 후보에만(후보 목록 첫 페이지와 같다). 사람이 많으면 2명만 겹쳐도 후보라 전부 붙이면 뜻이 없어진다
const STAR_LIMIT = 5;

type Picked = { day: number; row: number; unit: Unit; anchor: DOMRect };

export function EveryoneGrid({
  grid,
  participants,
  total,
  today,
  page,
  unit = 1,
  nowMs = 0,
  only,
  settings,
}: {
  grid: Grid;
  page?: DayPage;
  today: string | null;
  participants: HeatParticipant[];
  total: number;
  unit?: Unit;
  nowMs?: number; // 지난 칸 판정(묶은 칸)
  only?: string; // 이 참여자가 고른 시간만(사이드바에서 고른 사람, 읽기 전용 · 약속행)
  settings?: Parameters<typeof candidateSlots>[0]; // 있으면 후보가 될 칸을 ★로 표시(약속행)
}) {
  const shown = useMemo(
    () => (only ? participants.filter((p) => p.participantId === only) : participants),
    [participants, only],
  );
  const people = useMemo(() => peopleBySlot(shown), [shown]);
  const groups = useMemo(() => groupRows(grid.rows.length, unit), [grid.rows.length, unit]);
  const frameRows = useMemo(() => groupFrameRows(grid, groups, unit), [grid, groups, unit]);
  const [picked, setPicked] = useState<Picked | null>(null);
  // 후보 판정의 now는 30분 경계로 내려도 결과가 같다(후보 시작은 30분 경계) → 매초 다시 계산하지 않는다
  const slotNow = Math.floor(nowMs / SLOT_MS) * SLOT_MS;
  const cands = useMemo(
    () =>
      settings && !only && slotNow > 0
        ? candidateSlots(settings, participants, slotNow, STAR_LIMIT)
        : new Map<number, number>(),
    [settings, only, participants, slotNow],
  );
  // 칸(d, r)이 품은 후보의 최대 인원(없으면 0). 묶은 칸은 안의 30분 칸 중 가장 큰 값
  const markAt = (d: number, r: number): number => {
    const group = groups[r];
    if (!group || cands.size === 0) return 0;
    let best = 0;
    for (let row = group.start; row <= group.end; row += 1) {
      best = Math.max(best, cands.get(cellMs(grid, { day: d, row })) ?? 0);
    }
    return best;
  };

  // 범위·단위가 바뀌어 고른 칸이 사라졌으면 고르지 않은 것으로 본다
  const pickedValid =
    picked && picked.unit === unit && picked.day < grid.days.length && picked.row < groups.length
      ? picked
      : null;
  const max = maxAvailable(people);
  const indexOf = (id: string) => participants.findIndex((p) => p.participantId === id);

  // 칸(d, r)에 가능한 사람: 30분은 그 칸, 묶은 칸은 「내내 가능」. 지난 묶은 칸·범위 밖은 없음(이어 그리지 않음)
  const listAt = (d: number, r: number): HeatParticipant[] | undefined => {
    const group = groups[r];
    if (!group) return undefined;
    if (unit === 1) return people.get(cellMs(grid, { day: d, row: group.start }));
    const result = groupPeople(shown, people, grid, d, group, nowMs);
    return result.kind === "past" ? undefined : result.full;
  };

  // 마감 뒤 방장: 누른 ★ 칸이 속한 후보를 찾아 말풍선에서 바로 확정하게 한다(약속행)
  const confirmPick = useConfirmPick();
  let pickSpan: ReturnType<typeof candidateSpanAt> = null;
  if (confirmPick && settings && pickedValid && !only) {
    const group = groups[pickedValid.row];
    for (let row = group.start; row <= group.end; row += 1) {
      const slot = cellMs(grid, { day: pickedValid.day, row });
      if (cands.has(slot)) {
        pickSpan = candidateSpanAt(settings, participants, slotNow, slot, STAR_LIMIT);
        break;
      }
    }
  }

  let detail: Detail | null = null;
  if (pickedValid) {
    const day = grid.days[pickedValid.day];
    const group = groups[pickedValid.row];
    const date = `${day.label}(${day.weekday})`;
    detail =
      unit === 1
        ? {
            kind: "slot",
            title: `${date} ${slotRangeLabel(grid.rows[group.start].minute)}`,
            list: people.get(cellMs(grid, { day: pickedValid.day, row: group.start })) ?? [],
          }
        : {
            kind: "group",
            title: `${date} ${groupRangeLabel(grid, group)}`,
            result: groupPeople(shown, people, grid, pickedValid.day, group, nowMs),
          };
  }

  return (
    <div>
      <GridFrame
        grid={grid}
        label="모두의 가능 시간"
        today={today}
        page={page}
        rows={frameRows}
        rowClass={GROUP_ROW_CLASS[unit]}
        renderHeader={(day, index) => <DayHeaderText day={day} first={index === 0} />}
        renderCell={(d, r) => {
          const group = groups[r];
          const ms = cellMs(grid, { day: d, row: group.start });
          const day = grid.days[d];
          const selected = pickedValid?.day === d && pickedValid.row === r;
          const toggle = (anchor: DOMRect) =>
            setPicked(selected ? null : { day: d, row: r, unit, anchor });
          const here = listAt(d, r);
          const before = r > 0 && samePeople(here, listAt(d, r - 1));
          const after = r < groups.length - 1 && samePeople(here, listAt(d, r + 1));
          const mark = markAt(d, r);
          if (unit === 1) {
            const count = people.get(ms)?.length ?? 0;
            return (
              <HeatCell
                ms={ms}
                grouped={false}
                count={count}
                level={heatLevel(count, total)}
                selected={selected}
                before={before}
                after={after}
                cand={mark > 0}
                label={`${day.label}(${day.weekday}) ${slotRangeLabel(grid.rows[r].minute)} 가능 ${count}명${mark ? ", 후보 시간" : ""}`}
                single={Boolean(only)}
                onClick={toggle}
              />
            );
          }
          const result = groupPeople(shown, people, grid, d, group, nowMs);
          const range = `${day.label}(${day.weekday}) ${groupRangeLabel(grid, group)}`;
          if (result.kind === "past") {
            return (
              <button
                type="button"
                data-group={ms}
                aria-disabled="true"
                aria-label={`${range}, 지난 시간`}
                className="block h-full w-full cursor-default p-[3px] text-xs text-sub"
              >
                <span
                  aria-hidden="true"
                  className="flex h-full w-full items-center justify-center rounded-[8px] bg-muted"
                >
                  —
                </span>
              </button>
            );
          }
          const count = result.full.length;
          const partial = result.partial.length;
          return (
            <HeatCell
              ms={ms}
              grouped
              count={count}
              level={heatLevel(count, total)}
              selected={selected}
              before={before}
              after={after}
              cand={mark > 0}
              label={`${range} 내내 가능 ${count}명${partial > 0 ? `, 일부만 가능 ${partial}명` : ""}${mark ? ", 후보 시간 포함" : ""}`}
              single={Boolean(only)}
              onClick={toggle}
            />
          );
        }}
      />

      <div className={`mt-3 items-center gap-2 text-xs text-sub ${only ? "hidden" : "flex"}`}>
        <span>0명</span>
        <span className="flex overflow-hidden rounded-xs border border-line">
          {Array.from({ length: HEAT_LEVELS }, (_, i) => (
            <span key={i} className={`h-3 w-5 ${HEAT_CLASS[i]}`} />
          ))}
        </span>
        <span>{total}명 전원</span>
        {cands.size > 0 && (
          <span className="flex items-center gap-1">
            <span aria-hidden="true" className="text-cand">
              ★
            </span>
            후보
          </span>
        )}
        <span className="ml-auto font-medium text-text">
          {max > 0 ? `현재 최대 ${max}명 가능` : "아직 겹치는 시간이 없어요"}
        </span>
      </div>

      {detail && pickedValid && (
        <PeopleBubble
          anchor={pickedValid.anchor}
          onClose={() => setPicked(null)}
          footer={
            pickSpan && confirmPick ? (
              <button
                type="button"
                onClick={() => {
                  const iso = (ms: number) => toSeoulIsoString(new Date(ms));
                  confirmPick({
                    startAt: iso(pickSpan.startAt),
                    latestStartAt: iso(pickSpan.latestStartAt),
                    endAt: iso(pickSpan.endAt),
                    availableParticipantCount: pickSpan.count,
                    pickStart: iso(pickSpan.pickStart),
                  });
                  setPicked(null);
                }}
                className="mt-2.5 w-full rounded-control bg-blue px-3 py-2 text-sm font-bold text-white"
              >
                이 시간으로 확정
              </button>
            ) : null
          }
        >
          {(titleId) => (
            <PeopleDetail
              detail={detail}
              total={total}
              grid={grid}
              titleId={titleId}
              indexOf={indexOf}
            />
          )}
        </PeopleBubble>
      )}
    </div>
  );
}

// 위·아래로 이어진 칸: 칸 둘레 틈(3px)만큼 늘려 이웃 칸과 붙이고, 붙은 쪽 모서리를 없앤다(내 시간 JOIN_CLASS와 같은 방식)
const HEAT_JOIN: Record<string, string> = {
  "false-false": "h-full",
  "true-false": "-mt-[3px] h-[calc(100%+3px)] rounded-t-none",
  "false-true": "h-[calc(100%+3px)] rounded-b-none",
  "true-true": "-mt-[3px] h-[calc(100%+6px)] rounded-none",
};

function HeatCell({
  ms,
  grouped,
  count,
  level,
  selected,
  before,
  after,
  label,
  single,
  cand = false,
  onClick,
}: {
  ms: number;
  grouped: boolean;
  count: number;
  level: number;
  selected: boolean;
  before: boolean; // 위 칸과 같은 사람 → 이어 그림, 숫자 생략
  after: boolean;
  label: string;
  single: boolean; // 한 사람 보기: 고른 칸은 연파랑 + ✓(내 시간과 같은 모양), 누르기 없음
  cand?: boolean; // 후보가 될 칸: 숫자 옆 ★ 하나만(이어진 묶음의 첫 칸)
  onClick: (anchor: DOMRect) => void;
}) {
  if (single) {
    const on = count > 0;
    return (
      <span
        data-slot={grouped ? undefined : ms}
        data-group={grouped ? ms : undefined}
        role="img"
        aria-label={label.replace(/가능 1명$/, "가능").replace(/가능 0명$/, "불가능")}
        className="block h-full w-full p-[3px]"
      >
        <span
          className={`flex w-full items-start justify-center rounded-[8px] border pt-[5px] text-blue ${HEAT_JOIN[`${before}-${after}`]} ${
            on ? "border-blue-line bg-blue-soft" : "border-line bg-paper"
          } ${before ? "border-t-blue-soft" : ""} ${after ? "border-b-blue-soft" : ""}`}
        >
          {on && !before ? <Check className="h-3.5 w-3.5" /> : null}
        </span>
      </span>
    );
  }
  return (
    <button
      type="button"
      data-slot={grouped ? undefined : ms}
      data-group={grouped ? ms : undefined}
      data-heat-cell
      aria-pressed={selected}
      aria-label={label}
      onClick={(e) => onClick(e.currentTarget.getBoundingClientRect())}
      className="block h-full w-full p-[3px]"
    >
      <span
        className={`flex w-full items-start justify-center rounded-[8px] pt-[5px] text-xs font-bold ${HEAT_JOIN[`${before}-${after}`]} ${HEAT_CLASS[level]} ${
          level >= 3 ? "text-white" : "text-heat-ink"
        }`}
      >
        {cand && count > 0 && !before ? (
          <span aria-hidden="true" className="mr-0.5">
            ★
          </span>
        ) : null}
        {count > 0 && !before ? count : ""}
      </span>
    </button>
  );
}

type Detail =
  | { kind: "slot"; title: string; list: HeatParticipant[] }
  | { kind: "group"; title: string; result: GroupPeople };

const EMPTY = "이 시간에 가능한 사람이 없어요.";

// 말풍선 내용(약속행처럼 간단히): 동물 아이콘 + 이름만. 시각·인원 제목은 화면 낭독기용.
// 묶은 칸에서 일부만 가능한 사람은 흐리게 + 가능한 시간을 옆에 작게(R-29: 이름·방장 표시만)
function PeopleDetail({
  detail,
  total,
  grid,
  titleId,
  indexOf,
}: {
  detail: Detail;
  total: number;
  grid: Grid;
  titleId?: string;
  indexOf: (id: string) => number;
}) {
  const full = detail.kind === "slot" ? detail.list : detail.result.full;
  const partial = detail.kind === "slot" ? [] : detail.result.partial;
  return (
    <div data-people-detail>
      <p id={titleId} className="sr-only">
        {detail.title} · {detail.kind === "slot" ? "가능" : "내내 가능"} {full.length}/{total}명
      </p>
      {full.length === 0 && partial.length === 0 ? (
        <p className="text-sm text-sub">{EMPTY}</p>
      ) : (
        <Names
          people={[
            ...full.map((p) => ({ person: p })),
            ...partial.map((p) => ({ person: p.person, note: rangesText(grid, p.ranges) })),
          ]}
          indexOf={indexOf}
        />
      )}
    </div>
  );
}

function Names({
  people,
  indexOf,
}: {
  people: { person: HeatParticipant; note?: string }[];
  indexOf: (id: string) => number;
}) {
  // 5명이 넘으면 5명만 보이고 나머지는 「+N명 더 보기」로 연다(사람이 많으면 말풍선이 화면을 덮는다)
  const [open, setOpen] = useState(false);
  const shown = open ? people : people.slice(0, NAME_LIMIT);
  return (
    <>
      <ul
        className={`flex flex-col gap-1.5 ${open ? "max-h-[45vh] overflow-y-auto overscroll-contain" : ""}`}
      >
        {shown.map(({ person, note }) => (
          <li
            key={person.participantId}
            className={`flex items-center gap-2 text-sm ${note ? "opacity-60" : ""}`}
          >
            <AnimalAvatar index={Math.max(0, indexOf(person.participantId))} size={24} />
            <span className="min-w-0 truncate font-medium">{person.nickname}</span>
            {person.isHost && <span className="shrink-0 text-xs text-blue">방장</span>}
            {note && <span className="shrink-0 text-xs text-sub">{note}</span>}
          </li>
        ))}
      </ul>
      {people.length > NAME_LIMIT && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="mt-1.5 text-xs font-bold text-blue"
        >
          {open ? "접기" : `+${people.length - NAME_LIMIT}명 더 보기`}
        </button>
      )}
    </>
  );
}

const NAME_LIMIT = 5;

// 말풍선(약속행): 누른 칸 오른쪽(안 되면 왼쪽, 그래도 안 되면 위·아래)에 뜬다.
// 다른 곳을 누르거나 스크롤·Esc면 닫힌다. 칸을 다시 누르면 칸의 onClick이 닫는다
function PeopleBubble({
  anchor,
  onClose,
  children,
  footer,
}: {
  anchor: DOMRect;
  onClose: () => void;
  children: (titleId: string) => ReactNode;
  footer?: ReactNode; // 이름 목록 아래 버튼(마감 뒤 방장의 「이 시간으로 확정」)
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const place = () => {
      const w = node.offsetWidth;
      const h = node.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let side = "right";
      let left = anchor.right + 8;
      let top = anchor.top + anchor.height / 2 - h / 2;
      if (left + w > vw - 8) {
        if (anchor.left - w - 8 >= 8) {
          side = "left";
          left = anchor.left - w - 8;
        } else {
          side = "above";
          left = anchor.left + anchor.width / 2 - w / 2;
          top = anchor.top - h - 8;
          if (top < 8) {
            side = "below";
            top = anchor.bottom + 8;
          }
        }
      }
      left = Math.max(8, Math.min(vw - w - 8, left));
      top = Math.max(8, Math.min(vh - h - 8, top));
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
      node.style.setProperty(
        "--ax",
        `${Math.max(14, Math.min(w - 14, anchor.left + anchor.width / 2 - left))}px`,
      );
      node.style.setProperty(
        "--ay",
        `${Math.max(14, Math.min(h - 14, anchor.top + anchor.height / 2 - top))}px`,
      );
      node.dataset.side = side;
    };
    place();
    // 「더 보기」로 말풍선 크기가 바뀌면 화면 안에 다시 맞춘다
    const observer = new ResizeObserver(place);
    observer.observe(node);
    return () => observer.disconnect();
  }, [anchor]);

  useEffect(() => {
    const close = () => onCloseRef.current();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (box.current?.contains(target as Node)) return;
      if (target?.closest("[data-heat-cell]")) return; // 칸 누름은 칸 onClick이 처리(다른 칸이면 옮겨 뜸)
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-labelledby={titleId}
      data-people-bubble
      className="people-bubble fixed top-2 left-2 z-50 w-max max-w-[min(15rem,calc(100vw-16px))] rounded-[14px] border border-line bg-paper px-3 py-2.5 shadow-[0_6px_24px_rgb(36_48_71/0.14)]"
    >
      {children(titleId)}
      {footer}
    </div>,
    document.body,
  );
}
