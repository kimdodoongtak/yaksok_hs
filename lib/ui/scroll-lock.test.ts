import { describe, expect, it } from "vitest";
import { createScrollLock } from "./scroll-lock";

// 화면 스크롤 잠금(서랍·확인 창·사용법 안내가 같이 쓴다). 여러 겹이 동시에 잠가도
// 닫히는 순서와 관계없이 마지막 하나가 풀릴 때 원래 값으로 돌아가야 한다(마감 뒤 스크롤 안 되던 버그)
describe("createScrollLock", () => {
  it("한 겹: 잠그면 hidden, 풀면 원래 값", () => {
    const style = { overflow: "auto" };
    const lock = createScrollLock(style);
    const unlock = lock();
    expect(style.overflow).toBe("hidden");
    unlock();
    expect(style.overflow).toBe("auto");
  });

  it("두 겹을 연 순서대로(먼저 연 것부터) 닫아도 다 닫히면 풀린다", () => {
    const style = { overflow: "" };
    const lock = createScrollLock(style);
    const drawer = lock();
    const dialog = lock();
    drawer(); // 서랍이 먼저 닫힘(화면이 바뀌며 한꺼번에 사라지는 경우)
    expect(style.overflow).toBe("hidden"); // 확인 창은 아직 열려 있음
    dialog();
    expect(style.overflow).toBe("");
  });

  it("같은 풀기를 두 번 불러도 다른 겹의 잠금을 풀지 않는다", () => {
    const style = { overflow: "" };
    const lock = createScrollLock(style);
    const a = lock();
    const b = lock();
    a();
    a();
    expect(style.overflow).toBe("hidden");
    b();
    expect(style.overflow).toBe("");
  });
});
