import { describe, expect, it } from "vitest";
import { parseConfirmationBody } from "./confirm-input";

// 약속행: 방장이 이어진 후보 폭 안에서 끝 시각도 고른다. endAt은 없어도 된다(예전 요청 그대로)
describe("parseConfirmationBody (STATE-API-05 본문)", () => {
  const START = "2026-11-10T10:00:00+09:00";
  const END = "2026-11-10T12:30:00+09:00";

  it("startAt만 있으면 endAt 없이 ok", () => {
    expect(parseConfirmationBody({ startAt: START })).toEqual({
      kind: "ok",
      startAt: new Date(START),
      endAt: null,
    });
  });

  it("endAt도 있으면 함께 읽는다", () => {
    expect(parseConfirmationBody({ startAt: START, endAt: END })).toEqual({
      kind: "ok",
      startAt: new Date(START),
      endAt: new Date(END),
    });
  });

  it("endAt이 문자열이 아니면 400", () => {
    expect(parseConfirmationBody({ startAt: START, endAt: 123 })).toEqual({
      kind: "invalid_request",
    });
  });

  it("endAt 형식이 틀리면 422(endAt)", () => {
    expect(parseConfirmationBody({ startAt: START, endAt: "2026-11-10 12:30" })).toEqual({
      kind: "invalid_end_at",
    });
  });

  it("startAt 형식 오류가 endAt보다 먼저", () => {
    expect(parseConfirmationBody({ startAt: "bad", endAt: "bad" })).toEqual({
      kind: "invalid_start_at",
    });
  });
});
