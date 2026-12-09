import { describe, expect, it } from "vitest";
import {
  appendCandidates,
  formatSeoulRange,
  inviteUrl,
  isAvailableThroughout,
  candidatePeople,
  durationText,
  spanStarts,
  spanEnds,
  type CandidateItem,
} from "./format";

describe("formatSeoulRange", () => {
  it("한국 날짜·시각으로 표기한다 (기기 시간대 무관)", () => {
    expect(formatSeoulRange("2026-11-10T14:00:00+09:00", "2026-11-10T16:00:00+09:00")).toEqual({
      date: "11월 10일 (화)",
      time: "14:00 – 16:00",
    });
  });
  it("UTC 표기로 와도 한국 날짜로 읽는다 (UTC로는 전날)", () => {
    expect(formatSeoulRange("2026-11-09T15:30:00Z", "2026-11-09T16:30:00Z")).toEqual({
      date: "11월 10일 (화)",
      time: "00:30 – 01:30",
    });
  });
  it("다음 날 00:00에 끝나면 24:00", () => {
    expect(formatSeoulRange("2026-11-10T23:00:00+09:00", "2026-11-11T00:00:00+09:00").time).toBe(
      "23:00 – 24:00",
    );
  });
  it("그 밖에 날짜를 넘으면 끝 날짜를 함께 적는다", () => {
    expect(formatSeoulRange("2026-11-10T23:00:00+09:00", "2026-11-11T01:00:00+09:00").time).toBe(
      "23:00 – 11월 11일 01:00",
    );
  });
  it("연말 경계", () => {
    expect(formatSeoulRange("2026-12-31T23:30:00+09:00", "2027-01-01T00:00:00+09:00")).toEqual({
      date: "12월 31일 (목)",
      time: "23:30 – 24:00",
    });
  });
});

const c = (startAt: string, count = 2): CandidateItem => ({
  startAt,
  endAt: startAt,
  availableParticipantCount: count,
});

describe("appendCandidates", () => {
  it("다음 페이지를 뒤에 붙인다", () => {
    const first = [c("2026-11-10T10:00:00+09:00", 3), c("2026-11-10T10:30:00+09:00", 3)];
    const next = [c("2026-11-11T10:00:00+09:00")];
    expect(appendCandidates(first, next)).toEqual([...first, ...next]);
  });
  it("같은 시작 시각은 표기가 달라도 한 번만 둔다", () => {
    const first = [c("2026-11-10T10:00:00+09:00", 3)];
    expect(appendCandidates(first, [c("2026-11-10T01:00:00Z", 2)])).toEqual(first);
  });
  it("겹치는 후보(시작이 다름)는 묶지 않는다 (RESULT-07-02 미결)", () => {
    const list = appendCandidates(
      [c("2026-11-10T10:00:00+09:00")],
      [c("2026-11-10T10:30:00+09:00"), c("2026-11-10T11:00:00+09:00")],
    );
    expect(list).toHaveLength(3);
  });
});

describe("isAvailableThroughout", () => {
  const s = (iso: string) => Date.parse(iso);
  const slots = [s("2026-11-10T14:00:00+09:00"), s("2026-11-10T14:30:00+09:00")];

  it("구간의 모든 30분 칸이 있으면 참석 가능", () => {
    expect(
      isAvailableThroughout(
        { submitted: true, slots },
        "2026-11-10T14:00:00+09:00",
        "2026-11-10T15:00:00+09:00",
      ),
    ).toBe(true);
  });
  it("한 칸이라도 빠지면 불참", () => {
    expect(
      isAvailableThroughout(
        { submitted: true, slots },
        "2026-11-10T14:00:00+09:00",
        "2026-11-10T15:30:00+09:00",
      ),
    ).toBe(false);
  });
  it("제출하지 않았으면 슬롯이 있어도 불참", () => {
    expect(
      isAvailableThroughout(
        { submitted: false, slots },
        "2026-11-10T14:00:00+09:00",
        "2026-11-10T15:00:00+09:00",
      ),
    ).toBe(false);
  });
  it("Z 표기 구간도 같은 시각으로 비교한다", () => {
    expect(
      isAvailableThroughout(
        { submitted: true, slots },
        "2026-11-10T05:00:00Z",
        "2026-11-10T06:00:00Z",
      ),
    ).toBe(true);
  });
  it("잘못된 구간은 불참", () => {
    expect(isAvailableThroughout({ submitted: true, slots }, "x", "y")).toBe(false);
    expect(
      isAvailableThroughout(
        { submitted: true, slots },
        "2026-11-10T15:00:00+09:00",
        "2026-11-10T14:00:00+09:00",
      ),
    ).toBe(false);
  });
});

describe("inviteUrl", () => {
  it("초대 링크 주소", () => {
    expect(inviteUrl("https://example.com", "abc_DEF-123")).toBe(
      "https://example.com/p/abc_DEF-123",
    );
  });
});

describe("spanStarts (약속행 연속 후보에서 고를 수 있는 시작)", () => {
  it("startAt ~ latestStartAt을 30분씩, 각 구간 길이는 endAt - latestStartAt", () => {
    expect(
      spanStarts({
        startAt: "2026-11-11T09:00:00+09:00",
        endAt: "2026-11-11T12:00:00+09:00",
        latestStartAt: "2026-11-11T10:00:00+09:00",
        availableParticipantCount: 3,
      }),
    ).toEqual([
      { startAt: "2026-11-11T09:00:00+09:00", endAt: "2026-11-11T11:00:00+09:00" },
      { startAt: "2026-11-11T09:30:00+09:00", endAt: "2026-11-11T11:30:00+09:00" },
      { startAt: "2026-11-11T10:00:00+09:00", endAt: "2026-11-11T12:00:00+09:00" },
    ]);
  });
  it("latestStartAt이 없거나 startAt과 같으면 후보 그대로 하나", () => {
    const one = {
      startAt: "2026-11-11T09:00:00+09:00",
      endAt: "2026-11-11T11:00:00+09:00",
      availableParticipantCount: 2,
    };
    expect(spanStarts(one)).toEqual([{ startAt: one.startAt, endAt: one.endAt }]);
    expect(spanStarts({ ...one, latestStartAt: one.startAt })).toEqual([
      { startAt: one.startAt, endAt: one.endAt },
    ]);
  });
});

describe("candidatePeople (약속행: 후보 목록에 가능한 사람 명단)", () => {
  const t = (time: string) => Date.parse(`2026-11-11T${time}:00+09:00`);
  const range = (from: string, n: number) =>
    Array.from({ length: n }, (_, i) => t(from) + i * 1_800_000);
  const people = [
    {
      participantId: "1",
      nickname: "방장",
      isHost: true,
      submitted: true,
      slots: range("09:00", 6),
    },
    {
      participantId: "2",
      nickname: "민지",
      isHost: false,
      submitted: true,
      slots: range("09:00", 4),
    },
    {
      participantId: "3",
      nickname: "도윤",
      isHost: false,
      submitted: true,
      slots: range("10:00", 2),
    },
    {
      participantId: "4",
      nickname: "미제출",
      isHost: false,
      submitted: false,
      slots: range("09:00", 6),
    },
  ];

  it("후보 구간(소요 시간) 내내 가능한 제출자만 등록순으로", () => {
    const list = candidatePeople(people, {
      startAt: "2026-11-11T09:00:00+09:00",
      endAt: "2026-11-11T11:00:00+09:00",
      availableParticipantCount: 2,
    });
    expect(list.map((p) => p.nickname)).toEqual(["방장", "민지"]);
  });

  it("연속 후보는 시작 하나(가장 이른 시작)의 구간으로 센다 — 같은 묶음은 사람이 같다", () => {
    const list = candidatePeople(people, {
      startAt: "2026-11-11T09:00:00+09:00",
      latestStartAt: "2026-11-11T10:00:00+09:00",
      endAt: "2026-11-11T12:00:00+09:00",
      availableParticipantCount: 1,
    });
    // 소요 2시간 → 09:00~11:00 내내: 방장·민지
    expect(list.map((p) => p.nickname)).toEqual(["방장", "민지"]);
  });
});

describe("spanEnds (약속행: 시작을 정했을 때 고를 수 있는 끝)", () => {
  // 9:00~12:00 연속 후보, 최소 2시간(가장 늦은 시작 10:00)
  const span: CandidateItem = {
    startAt: "2026-11-11T09:00:00+09:00",
    endAt: "2026-11-11T12:00:00+09:00",
    latestStartAt: "2026-11-11T10:00:00+09:00",
    availableParticipantCount: 3,
  };
  it("시작 + 최소 시간 ~ 후보 끝을 30분씩", () => {
    expect(spanEnds(span, "2026-11-11T09:00:00+09:00")).toEqual([
      "2026-11-11T11:00:00+09:00",
      "2026-11-11T11:30:00+09:00",
      "2026-11-11T12:00:00+09:00",
    ]);
  });
  it("가장 늦은 시작이면 끝은 후보 끝 하나", () => {
    expect(spanEnds(span, "2026-11-11T10:00:00+09:00")).toEqual(["2026-11-11T12:00:00+09:00"]);
  });
  it("latestStartAt이 없으면 후보 끝 하나", () => {
    const one = { ...span, latestStartAt: undefined };
    expect(spanEnds(one, one.startAt)).toEqual([one.endAt]);
  });
});

describe("durationText (약속행 소요 시간 글자)", () => {
  it("시간과 분을 함께 쓴다", () => {
    expect(durationText("2026-12-11T09:30:00+09:00", "2026-12-11T12:00:00+09:00")).toBe(
      "2시간 30분",
    );
  });
  it("딱 떨어지면 분을 생략한다", () => {
    expect(durationText("2026-12-11T09:30:00+09:00", "2026-12-11T11:30:00+09:00")).toBe("2시간");
  });
  it("1시간 미만이면 분만 쓴다", () => {
    expect(durationText("2026-12-11T09:30:00+09:00", "2026-12-11T10:00:00+09:00")).toBe("30분");
  });
});
