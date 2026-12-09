"use client";

import type { Grid } from "@/lib/availability/grid";
import { UNITS, type RowGroup, type Unit } from "@/lib/availability/view";
import type { FrameRow } from "./grid-frame";

// 휴대폰 표시 단위 30분·1시간·2시간 (034). 「내 시간」과 「모두의 시간」이 같은 단위를 쓴다(보드 상태, R-40)
// 약속행 작은 알약. 화면에는 짧게 30m·1h·2h, 화면 낭독기 이름은 「30분」「1시간」「2시간」 그대로
const SHORT: Record<Unit, string> = { 1: "30m", 2: "1h", 4: "2h" };

export function UnitPicker({ unit, onChange }: { unit: Unit; onChange: (unit: Unit) => void }) {
  return (
    <div className="flex shrink-0 items-center">
      <div
        role="group"
        aria-label="표시 단위"
        className="flex h-10 items-stretch gap-0.5 rounded-xl bg-muted p-[3px]"
      >
        {UNITS.map((u) => (
          <button
            key={u.unit}
            type="button"
            aria-pressed={unit === u.unit}
            aria-label={u.label}
            onClick={() => onChange(u.unit)}
            className={`rounded-[9px] px-2 text-[13px] whitespace-nowrap tabular-nums ${
              unit === u.unit
                ? "bg-paper font-bold text-blue shadow-[0_1px_3px_rgb(36_48_71/0.10)]"
                : "text-sub"
            }`}
          >
            {SHORT[u.unit]}
          </button>
        ))}
      </div>
    </div>
  );
}

// 묶은 칸 행 높이(단위와 상관없이 모두 34px — 칸 크기는 그대로, 칸 수만 바뀐다)와 행 머리(묶음 시작 시각)
export const GROUP_ROW_CLASS: Record<Unit, string> = { 1: "h-slot", 2: "h-slot", 4: "h-slot" };

export function groupFrameRows(grid: Grid, groups: readonly RowGroup[], unit: Unit) {
  if (unit === 1) return undefined; // 30분은 GridFrame 기본(정시만 시각 표시)
  return groups.map<FrameRow>((g) => ({
    key: grid.rows[g.start].minute,
    label: grid.rows[g.start].label.replace(/^0/, ""),
    line: true,
  }));
}
