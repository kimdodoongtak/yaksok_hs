// 화면 도우미 — 선택자는 사용자가 보는 이름(역할·라벨·문구)을 쓴다
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

export const text = (page: Page, value: string | RegExp) =>
  page.getByText(value, { exact: false }).first();

export const menuOf = (page: Page) => page.getByRole("region", { name: "방장 메뉴" });
export const mineOf = (page: Page) => page.getByRole("region", { name: "내 참여" });
export const dialogOf = (page: Page) => page.getByRole("alertdialog");
export const identityOf = (page: Page) => page.getByLabel("내 닉네임과 역할").first();

// 시간 입력 화면: 헤더 「닉네임 · 역할」과 제목 「가능한 시간을 골라 주세요」(029)
export async function expectInputScreen(page: Page, nickname: string, timeout = 20_000) {
  await expect(identityOf(page)).toHaveText(new RegExp(`^${escape(nickname)} · `), { timeout });
  await expect(
    page.getByRole("heading", { name: "가능한 시간을 골라 주세요" }).first(),
  ).toBeVisible({ timeout });
}
export async function isInputScreen(page: Page, nickname: string): Promise<boolean> {
  const label = identityOf(page);
  if ((await label.count()) === 0) return false;
  const value = await label.textContent();
  return (
    value?.startsWith(`${nickname} · `) === true &&
    (await page.getByRole("heading", { name: "가능한 시간을 골라 주세요" }).first().isVisible())
  );
}

// 후보 화면(약속행): 큰 제목 대신 탭이 「시간표 | 후보 목록」으로 바뀐다. 후보 항목은 「후보 목록」 탭을 눌러야 보인다
export const CANDIDATES_TITLE = "후보 목록";
export async function openCandidateList(page: Page) {
  await closeSide(page); // 휴대폰: 열린 「약속 정보」 서랍이 탭을 덮는다
  await page.getByRole("tab", { name: "후보 목록" }).click();
}
export const RESULT_TEXT = "약속 시간이 확정됐어요";
export const CANCELLED_TITLE = "취소된 약속이에요";
export const JOIN_TITLE = "약속에 참여해 볼까요";
export const REGISTER_HOST_TITLE = "새 약속을 만들어 볼까요";

// 시간 입력 화면의 약속행 사이드바(약속 일정·방장 메뉴·명단·내 참여 정보).
// 좁은 화면은 왼쪽 서랍이라 포스트잇 「약속 정보」를 눌러 연다. 넓은 화면·다른 화면이면 아무것도 안 한다
export const sideOf = (page: Page) => page.getByRole("complementary", { name: "약속 정보" });
const sideTab = (page: Page) => page.getByRole("button", { name: "약속 정보", exact: true });
export async function openSide(page: Page) {
  const tab = sideTab(page);
  // 서랍은 lg(1024px) 미만에서만 있다. 좁은 화면은 ☰가 그려질 때까지 기다린다(이름이 먼저 뜨고 시간표·☰는 조금 뒤)
  if ((page.viewportSize()?.width ?? 1280) < 1024)
    await expect(tab).toBeVisible({ timeout: 15_000 });
  if (!(await tab.isVisible()) || (await tab.getAttribute("aria-expanded")) === "true") return;
  await tab.click();
  await expect(sideOf(page)).not.toHaveAttribute("inert");
  // 서랍은 열리면 「약속 정보 닫기」로 포커스를 옮긴다. 그 전에 다른 버튼에 포커스를 주면 빼앗긴다
  await expect(page.getByRole("button", { name: "약속 정보 닫기" })).toBeFocused();
}
export async function closeSide(page: Page) {
  const tab = sideTab(page);
  if (!(await tab.isVisible()) || (await tab.getAttribute("aria-expanded")) !== "true") return;
  await page.keyboard.press("Escape");
  await expect(tab).toHaveAttribute("aria-expanded", "false");
}
// 시간표 탭(모든 화면 폭): 「내 시간」·「모두의 시간」
export async function showTab(page: Page, name: "내 시간" | "모두의 시간") {
  await closeSide(page);
  await page.getByRole("tab", { name }).click();
}

export async function openManage(page: Page, action: string) {
  await openSide(page);
  const toggle = menuOf(page).getByRole("button", { name: "약속 관리", exact: true });
  if (await toggle.isVisible()) await toggle.click();
  await menuOf(page).getByRole("button", { name: action, exact: true }).click();
}

// 설정 변경·재조율의 응답 마감 선택(deadline-picker): 펼치기 → 날짜 → 시각 4자리 → 완료
export const deadlineButton = (scope: Page | Locator, label: string) =>
  scope.getByRole("button", { name: new RegExp(`^${escape(label)}: `) });
export async function pickDeadline(
  scope: Page | Locator,
  label: string,
  ymd: string,
  hhmm: string,
) {
  const button = deadlineButton(scope, label);
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  const panel = scope.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
  await pickCalendarDay(panel, ymd);
  await panel.getByLabel(/^마감 시각 직접 입력/).fill(hhmm.replace(":", ""));
  await panel.getByRole("button", { name: "완료" }).click();
  await expect(button).toHaveAttribute("data-value", localOf(ymd, hhmm));
}

export async function openList(page: Page): Promise<Locator> {
  await openSide(page);
  const toggle = page.getByRole("button", { name: "명단 보기" });
  if (await toggle.isVisible()) await toggle.click();
  return page.getByRole("region", { name: "참여자 명단" });
}
export const rowNames = (region: Locator) =>
  region
    .locator("li")
    .evaluateAll((items) => items.map((li) => (li as HTMLElement).innerText.replace(/\s+/g, "")));

export const noHScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
export async function expectNoHScroll(page: Page) {
  expect(await noHScroll(page), "가로 스크롤 없음").toBe(true);
}

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;

// 날짜 하루 전체 토글: 「11/12(목) 하루 전체 선택 또는 해제」
export function dayToggle(page: Page, ymd: string) {
  const d = new Date(`${ymd}T00:00:00Z`);
  const label = `${d.getUTCMonth() + 1}\\/${d.getUTCDate()}`;
  return page.getByRole("button", {
    name: new RegExp(`^${label}\\(.\\) 하루 전체 선택 또는 해제$`),
  });
}
// 설정·관리 달력의 날짜 버튼: 「11월 12일」(오늘이면 「11월 12일 오늘」)
export const dayLabel = (ymd: string) =>
  `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`;
export function calendarDay(scope: Page | Locator, ymd: string) {
  // 마감 선택 달력은 약속 기간 끝에 「약속 시작일」·「약속 종료일」이 붙는다
  return scope.getByRole("button", {
    name: new RegExp(`^${dayLabel(ymd)}( 오늘)?( 약속 (시작|종료)일)?$`),
  });
}
// 달력에서 날짜를 고른다. 다른 달이면 「다음 달」로 넘긴다
export async function pickCalendarDay(scope: Page | Locator, ymd: string) {
  for (let i = 0; i < 4; i += 1) {
    const day = calendarDay(scope, ymd);
    if ((await day.count()) > 0) return day.click();
    await scope.getByRole("button", { name: "다음 달" }).click();
  }
  throw new Error(`달력에서 ${ymd}를 찾지 못함`);
}

// 선택 칸 수(029: data-selected-slots)와 눌린 칸 수
export const selectedCount = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector("[data-selected-slots]");
    return p ? Number(p.getAttribute("data-selected-slots")) : null;
  });
export const pressedCells = (page: Page) =>
  page.locator('[aria-label="내 가능 시간"] button[aria-pressed="true"]').count();
export const myCell = (page: Page, ms: number) =>
  page.locator(`[aria-label="내 가능 시간"] button[data-slot="${ms}"]`);
// 휴대폰 1시간·2시간 보기의 묶은 칸(첫 30분 칸 시각, 034)
export const myGroup = (page: Page, ms: number) =>
  page.locator(`[aria-label="내 가능 시간"] button[data-group="${ms}"]`);
// 휴대폰 날짜 넘기기 줄의 구간 글자 「11월 16일 ~ 19일」(약속행 모양, 보이는 탭의 것, 034)
export const dayRange = (page: Page) => page.locator("[data-day-range]").filter({ visible: true });
// 휴대폰(약속행)은 한 주(일~토)씩 넘긴다. 날짜 계산은 "YYYY-MM-DD" 그대로(UTC 자정 기준, 요일만 본다)
export const addDay = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const weekStartOf = (ymd: string) => addDay(ymd, -new Date(`${ymd}T00:00:00Z`).getUTCDay());
// 그 날짜가 든 한 주(일~토)의 넘기기 줄 문구. 약속 밖 날짜도 칸으로 보이므로 늘 7일
export const weekRangeText = (ymd: string) =>
  rangeText(weekStartOf(ymd), addDay(weekStartOf(ymd), 6));
// 두 날짜가 같은 주(일~토)인지
export const sameWeek = (a: string, b: string) => weekStartOf(a) === weekStartOf(b);
// 휴대폰: 그 날짜가 든 주가 보일 때까지 「다음 주」·「이전 주」를 누른다. 넓은 화면(넘기기 없음)은 그대로
export async function showDay(page: Page, ymd: string) {
  for (let i = 0; i < 8; i += 1) {
    const range = dayRange(page);
    if ((await range.count()) === 0) return;
    const shown = (await range.textContent()) ?? "";
    if (shown === weekRangeText(ymd)) return;
    const m = shown.match(/(\d+)월 (\d+)일/);
    const first = m ? Number(m[1]) * 100 + Number(m[2]) : 0;
    const target =
      Number(weekStartOf(ymd).slice(5, 7)) * 100 + Number(weekStartOf(ymd).slice(8, 10));
    // 해가 바뀌는 주(12월 → 1월)는 1월이 뒤
    const later =
      first >= 1200 && target < 200 ? true : first < 200 && target >= 1200 ? false : target > first;
    await page
      .getByRole("button", { name: later ? "다음 주" : "이전 주" })
      .filter({ visible: true })
      .click();
    await expect(range).not.toHaveText(shown);
  }
}
export const rangeText = (from: string, to = from) => {
  const [m1, d1, m2, d2] = [
    from.slice(5, 7),
    from.slice(8, 10),
    to.slice(5, 7),
    to.slice(8, 10),
  ].map(Number);
  if (from === to) return `${m1}월 ${d1}일`;
  return m1 === m2 ? `${m1}월 ${d1}일 ~ ${d2}일` : `${m1}월 ${d1}일 ~ ${m2}월 ${d2}일`;
};
// 날짜 하루 글자 「11/16 (월)」(하루 전체 선택 알림 등)
export const dayText = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} (${WEEKDAY[d.getUTCDay()]})`;
};

export const storageKeys = (page: Page, promiseId: string, inviteToken: string) =>
  page.evaluate(
    ([p, t]) =>
      Object.keys(localStorage).filter(
        (k) => k.startsWith(`yaksok:availability:${p}:`) || k === `yaksok:setup:${t}`,
      ),
    [promiseId, inviteToken],
  );

export async function fillAuth(page: Page, nickname: string, pin: string, submit: string) {
  await page.locator("#nickname").fill(nickname);
  await page.locator("#pin").fill(pin);
  await page.getByRole("button", { name: submit, exact: true }).click();
}

// 시간 입력 화면 머리글의 마감 표기 (lib/availability/sync.ts formatSeoulDateTime)
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
export const deadlineText = (ymd: string, hhmm: string) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return `마감 ${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEKDAY[d.getUTCDay()]}) ${hhmm}`;
};
export const localOf = (ymd: string, hhmm: string) => `${ymd}T${hhmm}`; // datetime-local 입력값

function escape(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// 화면 색 비교용: Tailwind 토큰 --color-danger
export const DANGER_RGB = "rgb(204, 32, 27)"; // 약속행 위험색 #cc201b (이전 zeus #b63838)
