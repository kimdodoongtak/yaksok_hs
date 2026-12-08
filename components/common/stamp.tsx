// 약속행 상태 도장 (yaksok_hs 「status-stamp」). 끝난 약속·잘못된 링크 안내 위에 찍는 둥근 이중 테두리 도장
// 꾸밈이라 화면 읽기 프로그램에는 숨긴다(같은 뜻을 아래 제목이 말한다)
const STAMPS = {
  cancelled: { word: "운행취소", en: "CANCELLED", tone: "text-danger" },
  expired: { word: "운행종료", en: "EXPIRED", tone: "text-ink" },
  invalid: { word: "노선없음", en: "NO ROUTE", tone: "text-sub" },
} as const;

export type StampKind = keyof typeof STAMPS;

export function StatusStamp({ kind }: { kind: StampKind }) {
  const s = STAMPS[kind];
  return (
    <div
      aria-hidden="true"
      data-kind={kind}
      className={`mx-auto flex size-[124px] shrink-0 -rotate-12 flex-col items-center justify-center gap-2 rounded-full border-4 border-double border-current outline outline-1 -outline-offset-[9px] outline-current ${s.tone}`}
    >
      <span className="text-[8px] tracking-[0.14em]">YAKSOK LINE</span>
      <strong className="text-[23px] leading-[1.1] font-extrabold">{s.word}</strong>
      <small className="text-[8px] tracking-[0.14em]">{s.en}</small>
    </div>
  );
}
