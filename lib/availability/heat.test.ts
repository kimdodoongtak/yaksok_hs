import { describe, expect, it } from "vitest";
import { buildGrid, cellMs } from "./grid";
import {
  candidateSlots,
  candidateSpanAt,
  groupPeople,
  heatLevel,
  maxAvailable,
  peopleBySlot,
  rangesText,
  samePeople,
} from "./heat";

const A = Date.parse("2026-11-10T14:00:00+09:00");
const B = Date.parse("2026-11-10T14:30:00+09:00");

describe("peopleBySlot", () => {
  it("칸별 가능한 사람을 등록순으로 모은다. 미제출·빈 제출([])은 세지 않는다", () => {
    const map = peopleBySlot([
      { participantId: "1", nickname: "방장", isHost: true, slots: [A, B] },
      { participantId: "2", nickname: "미제출", isHost: false, slots: [] },
      { participantId: "3", nickname: "셋", isHost: false, slots: [A, A] },
    ]);
    expect(map.get(A)?.map((p) => p.nickname)).toEqual(["방장", "셋"]);
    expect(map.get(B)?.map((p) => p.nickname)).toEqual(["방장"]);
    expect(map.size).toBe(2);
  });
});

describe("heatLevel (분모 = 전체 참여자)", () => {
  it("0명은 0단계, 전원은 마지막 단계", () => {
    expect(heatLevel(0, 5)).toBe(0);
    expect(heatLevel(5, 5)).toBe(4);
    expect(heatLevel(1, 1)).toBe(4);
  });
  it("비율에 따라 1~3단계", () => {
    expect([1, 2, 3, 4].map((n) => heatLevel(n, 5))).toEqual([1, 2, 2, 3]);
    expect(heatLevel(1, 30)).toBe(1);
    expect(heatLevel(29, 30)).toBe(3);
  });
  it("참여자가 없으면 0", () => {
    expect(heatLevel(0, 0)).toBe(0);
  });
});

// 034 모두의 시간 묶은 칸. 하루 10:00~14:00(30분 8칸), 2시간 묶음 = 10:00–12:00(행 0~3)
const G = buildGrid({
  dateRangeStart: "2026-11-17",
  dateRangeEnd: "2026-11-17",
  dailyStartTime: "10:00",
  dailyEndTime: "14:00",
});
const at = (row: number) => cellMs(G, { day: 0, row });
const TWO_HOURS = { start: 0, end: 3 };
const person = (id: string, rows: number[]) => ({
  participantId: id,
  nickname: id,
  isHost: false,
  slots: rows.map(at),
});

describe("groupPeople (묶은 칸의 내내 가능·일부만 가능, 034)", () => {
  it("2시간 칸의 수는 네 칸 모두 가능한 사람만 센다", () => {
    const list = [
      person("철수", [0, 1, 2, 3]),
      person("영희", [0, 1]),
      person("민수", [0, 1, 2, 3, 4]),
    ];
    const result = groupPeople(list, peopleBySlot(list), G, 0, TWO_HOURS, 0);
    expect(result.full.map((p) => p.nickname)).toEqual(["철수", "민수"]);
    expect(result.total).toBe(4);
  });

  it("일부만 가능한 사람은 가능한 시간과 함께 따로 나온다", () => {
    const list = [person("철수", [0, 1]), person("영희", [0, 2, 3])];
    const result = groupPeople(list, peopleBySlot(list), G, 0, TWO_HOURS, 0);
    expect(result.full).toEqual([]);
    expect(result.partial.map((p) => ({ name: p.person.nickname, ranges: p.ranges }))).toEqual([
      { name: "철수", ranges: [{ start: 0, end: 1 }] },
      {
        name: "영희",
        ranges: [
          { start: 0, end: 0 },
          { start: 2, end: 3 },
        ],
      },
    ]);
  });
});

describe("groupPeople 경계 (034)", () => {
  it("지난 칸은 셈에서 뺀다 — 지난 10:00에 없던 사람도 남은 세 칸 모두면 내내 가능", () => {
    const list = [person("철수", [1, 2, 3]), person("영희", [0, 1])];
    const result = groupPeople(list, peopleBySlot(list), G, 0, TWO_HOURS, at(0));
    expect(result.total).toBe(3);
    expect(result.full.map((p) => p.nickname)).toEqual(["철수"]);
    expect(result.partial).toEqual([{ person: list[1], ranges: [{ start: 1, end: 1 }] }]);
  });

  it("전부 지났으면 past, 지난 칸에만 가능한 사람은 나오지 않는다", () => {
    const list = [person("철수", [0, 1, 2, 3])];
    expect(groupPeople(list, peopleBySlot(list), G, 0, TWO_HOURS, at(3))).toEqual({
      kind: "past",
      total: 0,
      full: [],
      partial: [],
    });
  });

  it("아무도 없으면 둘 다 비어 있다. 제출하지 않은 사람([])은 나오지 않는다", () => {
    const list = [person("미제출", []), person("오후", [6, 7])];
    const result = groupPeople(list, peopleBySlot(list), G, 0, TWO_HOURS, 0);
    expect(result).toEqual({ kind: "open", total: 4, full: [], partial: [] });
  });

  it("목록 순서는 등록순(늦은 시간에 가능한 사람이 먼저 등록했어도)", () => {
    const list = [person("가", [3]), person("나", [0, 1, 2, 3]), person("다", [0])];
    const result = groupPeople(list, peopleBySlot(list), G, 0, TWO_HOURS, 0);
    expect(result.full.map((p) => p.nickname)).toEqual(["나"]);
    expect(result.partial.map((p) => p.person.nickname)).toEqual(["가", "다"]);
  });

  it("30분 칸(한 칸 묶음)은 그 30분에 가능한 사람만, 일부만 가능은 없다", () => {
    const list = [person("철수", [2]), person("영희", [1, 3])];
    const result = groupPeople(list, peopleBySlot(list), G, 0, { start: 2, end: 2 }, 0);
    expect(result.total).toBe(1);
    expect(result.full.map((p) => p.nickname)).toEqual(["철수"]);
    expect(result.partial).toEqual([]);
  });

  it("가능한 시간 글자: 「10:00–11:00, 11:30–12:00」", () => {
    expect(
      rangesText(G, [
        { start: 0, end: 1 },
        { start: 3, end: 3 },
      ]),
    ).toBe("10:00–11:00, 11:30–12:00");
  });
});

describe("maxAvailable", () => {
  it("한 칸에 가장 많이 겹친 인원을 준다. 아무도 없으면 0", () => {
    const map = peopleBySlot([
      { participantId: "1", nickname: "가", isHost: true, slots: [A, B] },
      { participantId: "2", nickname: "나", isHost: false, slots: [A] },
    ]);
    expect(maxAvailable(map)).toBe(2);
    expect(maxAvailable(peopleBySlot([]))).toBe(0);
  });
});

describe("samePeople (모두의 시간: 이웃 칸 이어 그리기, 약속행)", () => {
  const p = (id: string) => ({ participantId: id, nickname: id, isHost: false, slots: [] });
  it("가능한 사람이 똑같으면(순서 무관) 이어진다", () => {
    expect(samePeople([p("1"), p("2")], [p("2"), p("1")])).toBe(true);
  });
  it("사람이 다르거나 수가 다르면 끊긴다", () => {
    expect(samePeople([p("1"), p("2")], [p("1"), p("3")])).toBe(false);
    expect(samePeople([p("1")], [p("1"), p("2")])).toBe(false);
  });
  it("빈 칸(0명)끼리는 잇지 않는다", () => {
    expect(samePeople([], [])).toBe(false);
    expect(samePeople(undefined, [p("1")])).toBe(false);
    expect(samePeople([p("1")], undefined)).toBe(false);
  });
});

describe("candidateSlots (약속행: 모두의 시간에서 후보가 될 칸 미리 표시)", () => {
  const settings = {
    dateRangeStart: "2026-11-11",
    dateRangeEnd: "2026-11-12",
    dailyStartTime: "09:00",
    dailyEndTime: "13:00",
    durationMinutes: 60,
  };
  const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+09:00`);
  const slotsFrom = (date: string, from: string, count: number) =>
    Array.from({ length: count }, (_, i) => at(date, from) + i * 30 * 60_000);
  const now = at("2026-11-10", "12:00");

  it("2명 이상이 소요 시간 내내 함께 가능한 칸만 고른다", () => {
    const set = candidateSlots(
      settings,
      [
        {
          participantId: "1",
          nickname: "가",
          isHost: true,
          slots: slotsFrom("2026-11-11", "09:00", 6),
        },
        {
          participantId: "2",
          nickname: "나",
          isHost: false,
          slots: slotsFrom("2026-11-11", "09:30", 3),
        },
      ],
      now,
    );
    // 공통 가능: 09:30~11:00 (3칸) ≥ 60분 → 세 칸 모두 후보, 값은 그 칸 후보의 인원
    expect([...set.entries()].sort((a, b) => a[0] - b[0])).toEqual(
      slotsFrom("2026-11-11", "09:30", 3).map((ms) => [ms, 2]),
    );
  });

  it("함께 가능한 시간이 소요 시간보다 짧으면 표시하지 않는다", () => {
    const set = candidateSlots(
      settings,
      [
        {
          participantId: "1",
          nickname: "가",
          isHost: true,
          slots: slotsFrom("2026-11-11", "09:00", 1),
        },
        {
          participantId: "2",
          nickname: "나",
          isHost: false,
          slots: slotsFrom("2026-11-11", "09:00", 1),
        },
      ],
      now,
    );
    expect(set.size).toBe(0);
  });

  it("혼자만 가능한 시간은 후보가 아니다", () => {
    const set = candidateSlots(
      settings,
      [
        {
          participantId: "1",
          nickname: "가",
          isHost: true,
          slots: slotsFrom("2026-11-11", "09:00", 6),
        },
      ],
      now,
    );
    expect(set.size).toBe(0);
  });

  it("이미 지난 시작은 후보가 아니다", () => {
    const slots = slotsFrom("2026-11-11", "09:00", 4);
    const set = candidateSlots(
      settings,
      [
        { participantId: "1", nickname: "가", isHost: true, slots },
        { participantId: "2", nickname: "나", isHost: false, slots },
      ],
      at("2026-11-11", "09:30"),
    );
    // 시작 10:00만 남음 → 10:00, 10:30 칸
    expect([...set.keys()].sort((a, b) => a - b)).toEqual(slotsFrom("2026-11-11", "10:00", 2));
  });

  it("limit을 주면 순위(인원 많은 순, 같으면 이른 순) 상위 후보의 칸만 고른다", () => {
    const set = candidateSlots(
      settings,
      [
        {
          participantId: "1",
          nickname: "가",
          isHost: true,
          slots: slotsFrom("2026-11-11", "09:00", 8),
        },
        {
          participantId: "2",
          nickname: "나",
          isHost: false,
          slots: slotsFrom("2026-11-11", "09:00", 8),
        },
        {
          participantId: "3",
          nickname: "다",
          isHost: false,
          slots: slotsFrom("2026-11-12", "09:00", 2),
        },
        {
          participantId: "1b",
          nickname: "라",
          isHost: false,
          slots: slotsFrom("2026-11-12", "09:00", 2),
        },
        {
          participantId: "1c",
          nickname: "마",
          isHost: false,
          slots: slotsFrom("2026-11-12", "09:00", 2),
        },
      ],
      now,
      1,
    );
    // 1위: 12일 09:00~10:00 3명. 11일 2명 후보는 빠진다
    expect([...set.keys()].sort((a, b) => a - b)).toEqual(slotsFrom("2026-11-12", "09:00", 2));
  });

  it("여러 후보가 겹치는 칸은 가장 많은 인원으로 센다(순위가 높을수록 밝게 보이게)", () => {
    const set = candidateSlots(
      settings,
      [
        {
          participantId: "1",
          nickname: "가",
          isHost: true,
          slots: slotsFrom("2026-11-11", "09:00", 4),
        },
        {
          participantId: "2",
          nickname: "나",
          isHost: false,
          slots: slotsFrom("2026-11-11", "09:00", 4),
        },
        {
          participantId: "3",
          nickname: "다",
          isHost: false,
          slots: slotsFrom("2026-11-11", "09:00", 2),
        },
      ],
      now,
    );
    // 09:00~10:00 3명 후보, 09:30~11:00 2명 후보 → 09:30 칸은 3명(더 높은 순위)
    expect(set.get(at("2026-11-11", "09:00"))).toBe(3);
    expect(set.get(at("2026-11-11", "09:30"))).toBe(3);
    expect(set.get(at("2026-11-11", "10:00"))).toBe(2);
    expect(set.get(at("2026-11-11", "10:30"))).toBe(2);
  });
});

describe("candidateSpanAt (약속행: 시간표 칸을 눌러 바로 확정)", () => {
  const settings = {
    dateRangeStart: "2026-11-11",
    dateRangeEnd: "2026-11-12",
    dailyStartTime: "09:00",
    dailyEndTime: "13:00",
    durationMinutes: 60,
  };
  const at = (time: string) => Date.parse(`2026-11-11T${time}:00+09:00`);
  const slotsFrom = (from: string, count: number) =>
    Array.from({ length: count }, (_, i) => at(from) + i * 30 * 60_000);
  const now = Date.parse("2026-11-10T12:00:00+09:00");
  const people = [
    { participantId: "1", nickname: "가", isHost: true, slots: slotsFrom("09:00", 4) },
    { participantId: "2", nickname: "나", isHost: false, slots: slotsFrom("09:00", 4) },
    { participantId: "3", nickname: "다", isHost: false, slots: slotsFrom("09:00", 2) },
  ];

  it("누른 칸을 품은 후보 중 인원이 가장 많은 후보와, 그 칸을 품는 가장 이른 시작을 준다", () => {
    // 후보: 09:00~10:00 3명 / 09:30~11:00(시작 09:30~10:00) 2명
    expect(candidateSpanAt(settings, people, now, at("09:30"))).toEqual({
      startAt: at("09:00"),
      latestStartAt: at("09:00"),
      endAt: at("10:00"),
      count: 3,
      pickStart: at("09:00"),
    });
    expect(candidateSpanAt(settings, people, now, at("10:30"))).toEqual({
      startAt: at("09:30"),
      latestStartAt: at("10:00"),
      endAt: at("11:00"),
      count: 2,
      pickStart: at("10:00"),
    });
  });

  it("후보가 아닌 칸은 null", () => {
    expect(candidateSpanAt(settings, people, now, at("11:00"))).toBeNull();
  });
});
