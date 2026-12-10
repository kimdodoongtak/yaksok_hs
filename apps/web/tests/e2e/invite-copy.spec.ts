// 사이드바(좁은 화면은 ☰ 서랍) 안에서 초대 링크를 복사한다 (약속행)
import { test, expect } from "./support/fixtures";
import { expectInputScreen, openSide, sideOf } from "./support/ui";

test("사이드바에서 초대 링크 복사 — 모집 중에 참여자·방장 모두", async ({ seed, app }) => {
  const P = await seed.collecting({ members: 1 });
  for (const who of [
    { token: P.hostToken, nick: P.hostNick, label: "방장" },
    { token: P.members[0].token, nick: P.members[0].nickname, label: "참여자" },
  ]) {
    const { page } = await app.open(P, who.token, who.label);
    await expectInputScreen(page, who.nick);
    await openSide(page);
    // 브라우저 권한 없이도 되게 클립보드 쓰기를 가로채 기록한다(크로미움·웹킷 공통)
    await page.evaluate(() => {
      (window as unknown as { __copied?: string }).__copied = undefined;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (t: string) => {
            (window as unknown as { __copied?: string }).__copied = t;
          },
        },
      });
    });
    const button = sideOf(page).getByRole("button", { name: "초대 링크 복사" });
    await expect(button).toBeVisible();
    await button.click();
    await expect(sideOf(page).getByRole("button", { name: "복사했어요" })).toBeVisible();
    const copied = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied);
    expect(copied).toMatch(/\/p\/[A-Za-z0-9_-]+$/);
  }
});
