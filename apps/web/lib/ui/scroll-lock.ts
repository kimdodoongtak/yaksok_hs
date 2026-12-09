// 화면(body) 스크롤 잠금을 여러 겹이 함께 쓴다 — 서랍·확인 창·사용법 안내.
// 각자 「잠그기 전 값」을 기억했다 되돌리면, 두 겹이 한꺼번에 닫힐 때 순서에 따라 hidden이 남는다
// (서랍을 연 채 응답 마감 → 화면이 바뀌며 둘 다 사라짐 → 스크롤 안 됨). 그래서 잠근 겹 수를 세고
// 첫 겹이 잠글 때의 값을 마지막 겹이 풀 때 되돌린다
export function createScrollLock(style: { overflow: string }) {
  let count = 0;
  let saved = "";
  return function lock(): () => void {
    if (count === 0) saved = style.overflow;
    count += 1;
    style.overflow = "hidden";
    let released = false;
    return () => {
      if (released) return; // 같은 풀기를 두 번 불러도 한 번만
      released = true;
      count -= 1;
      if (count === 0) style.overflow = saved;
    };
  };
}

let bodyLock: (() => () => void) | null = null;

// 브라우저 body 스크롤 잠금. 돌려받은 함수로 푼다
export function lockBodyScroll(): () => void {
  bodyLock ??= createScrollLock(document.body.style);
  return bodyLock();
}
