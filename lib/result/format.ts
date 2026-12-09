// 후보·확정 일정 표기와 후보 목록 처리 (018). 브라우저에서도 import하는 순수 함수다
// 시각은 epoch ms에 +9시간을 더해 UTC 메서드로 읽는다. 기기 시간대와 무관하다(TIME-01-01)

import { toSeoulIsoString } from "@/lib/time/seoul";

const MINUTE_MS = 60_000;
const SEOUL_OFFSET_MS = 9 * 60 * MINUTE_MS;
const SLOT_MS = 30 * MINUTE_MS;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function seoulParts(ms: number) {
  const d = new Date(ms + SEOUL_OFFSET_MS);
  return {
    ymd: d.toISOString().slice(0, 10),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: WEEKDAYS[d.getUTCDay()],
    hm: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`,
  };
}

function nextYmd(ymd: string): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + 24 * 60 * MINUTE_MS).toISOString().slice(0, 10);
}

// { date: "11월 10일 (화)", time: "14:00 – 16:00" }. 다음 날 00:00에 끝나면 "24:00"(TIME-05-02)
export function formatSeoulRange(startAt: string, endAt: string): { date: string; time: string } {
  const start = seoulParts(Date.parse(startAt));
  const end = seoulParts(Date.parse(endAt));
  let endLabel = end.hm;
  if (end.ymd !== start.ymd) {
    endLabel =
      end.hm === "00:00" && end.ymd === nextYmd(start.ymd)
        ? "24:00"
        : `${end.month}월 ${end.day}일 ${end.hm}`;
  }
  return {
    date: `${start.month}월 ${start.day}일 (${start.weekday})`,
    time: `${start.hm} – ${endLabel}`,
  };
}

export type CandidateItem = {
  startAt: string;
  endAt: string;
  latestStartAt?: string; // 약속행 연속 후보: startAt ~ latestStartAt 중 시작을 골라 확정(없으면 startAt 하나)
  availableParticipantCount: number;
};

// "더 보기"로 받은 다음 페이지를 붙인다. 페이지 사이에 계산 결과가 바뀌어 같은 시작 시각이 다시 오면 한 번만 둔다
// 겹치는 후보(RESULT-07-02 ❗미결)는 시작 시각이 다르므로 묶지 않고 각각 둔다
export function appendCandidates(
  current: readonly CandidateItem[],
  incoming: readonly CandidateItem[],
): CandidateItem[] {
  const seen = new Set(current.map((c) => Date.parse(c.startAt)));
  const next = [...current];
  for (const candidate of incoming) {
    const key = Date.parse(candidate.startAt);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(candidate);
  }
  return next;
}

// 방장이 이 구간 전체에 가능하다고 제출했는지 (RESULT-04-02 방장 불참 안내, RESULT-03-01 연속 충족)
// 제출하지 않았으면 집계에 들어가지 않으므로 불참으로 본다
export function isAvailableThroughout(
  me: { submitted: boolean; slots: readonly number[] },
  startAt: string,
  endAt: string,
): boolean {
  if (!me.submitted) return false;
  const start = Date.parse(startAt);
  const end = Date.parse(endAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return false;
  const set = new Set(me.slots);
  for (let t = start; t < end; t += SLOT_MS) {
    if (!set.has(t)) return false;
  }
  return true;
}

export function inviteUrl(origin: string, inviteToken: string): string {
  return `${origin}/p/${encodeURIComponent(inviteToken)}`;
}

// 약속행 연속 후보에서 방장이 고를 수 있는 시작(30분 간격)과 그 구간. 길이 = endAt - latestStartAt(소요 시간)
// latestStartAt이 없으면(이전 응답) 후보 그대로 하나
export function spanStarts(candidate: CandidateItem): { startAt: string; endAt: string }[] {
  const first = Date.parse(candidate.startAt);
  const latest = candidate.latestStartAt ? Date.parse(candidate.latestStartAt) : first;
  if (latest <= first) return [{ startAt: candidate.startAt, endAt: candidate.endAt }];
  const length = Date.parse(candidate.endAt) - latest;
  const starts: { startAt: string; endAt: string }[] = [];
  for (let t = first; t <= latest; t += 30 * MINUTE_MS) {
    starts.push({
      startAt: toSeoulIsoString(new Date(t)),
      endAt: toSeoulIsoString(new Date(t + length)),
    });
  }
  return starts;
}

// 약속행: 시작을 정했을 때 방장이 고를 수 있는 끝(시작 + 최소 시간 ~ 후보 끝, 30분 간격). 최소 시간 = endAt - latestStartAt
// latestStartAt이 없으면(이전 응답) 후보 끝 하나
export function spanEnds(candidate: CandidateItem, startAt: string): string[] {
  const end = Date.parse(candidate.endAt);
  if (!candidate.latestStartAt) return [candidate.endAt];
  const length = end - Date.parse(candidate.latestStartAt);
  const ends: string[] = [];
  for (let t = Date.parse(startAt) + length; t <= end; t += 30 * MINUTE_MS) {
    ends.push(toSeoulIsoString(new Date(t)));
  }
  return ends.length > 0 ? ends : [candidate.endAt];
}

// 약속행: 후보 목록에 띄우는 가능한 사람 명단(등록순). 연속 후보는 같은 묶음이면 사람이 같으므로
// 가장 이른 시작의 구간(startAt ~ startAt + 소요 시간)으로 센다. 소요 시간 = endAt - latestStartAt
export function candidatePeople<P extends { submitted: boolean; slots: readonly number[] }>(
  people: readonly P[],
  candidate: CandidateItem,
): P[] {
  const first = Date.parse(candidate.startAt);
  const latest = candidate.latestStartAt ? Date.parse(candidate.latestStartAt) : first;
  const length = Date.parse(candidate.endAt) - latest;
  const endAt = toSeoulIsoString(new Date(first + length));
  return people.filter((person) => isAvailableThroughout(person, candidate.startAt, endAt));
}

// 「2시간 30분」 (약속행 확정 창·확정 티켓)
export function durationText(startAt: string, endAt: string): string {
  const minutes = Math.round((Date.parse(endAt) - Date.parse(startAt)) / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 ? `${hours}시간` : "", rest > 0 ? `${rest}분` : ""].filter(Boolean).join(" ");
}
