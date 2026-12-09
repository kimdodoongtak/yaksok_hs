// 약속행 진행 단계 (yaksok_hs 「journey-stages」): 발권 → 모집 → 마감 → 확정
// 점과 선으로 지금 단계까지 파랗게 칠하고, 지금 단계 점에는 파란 빛 띠를 두른다. 화면 흐름은 바꾸지 않고 보여 주기만 한다
const STAGES = ["발권", "모집", "마감", "확정"] as const;

export type JourneyStage = 0 | 1 | 2 | 3;

export function JourneyProgress({ stage }: { stage: JourneyStage }) {
  return (
    <ol aria-label="약속 진행 상태" className="flex">
      {STAGES.map((label, index) => {
        const reached = index <= stage;
        const current = index === stage;
        return (
          <li
            key={label}
            aria-current={current ? "step" : undefined}
            className={`relative grid flex-1 justify-items-center gap-2 text-[11px] ${
              current ? "font-bold text-text" : "text-sub"
            }`}
          >
            {index > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-1 right-1/2 -left-1/2 h-px ${reached ? "bg-blue" : "bg-line"}`}
              />
            )}
            <span
              aria-hidden="true"
              className={`relative z-10 size-[9px] rounded-full border ${
                reached ? "border-blue bg-blue" : "border-line bg-bg"
              } ${current ? "shadow-[0_0_0_4px_rgb(56_84_223/0.18),0_0_12px_2px_rgb(56_84_223/0.45)]" : ""}`}
            >
              {/* 지금 단계: 동그라미 둘레에 은은하게 숨 쉬는 파란 빛 */}
              {current && (
                <span className="absolute -inset-[7px] animate-pulse rounded-full bg-blue/20 motion-reduce:animate-none" />
              )}
            </span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}
