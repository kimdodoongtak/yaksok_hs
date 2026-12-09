"use client";

import { useState } from "react";

// PIN 네 칸 상자 (약속행, 참여 카드·방장 등록 공통)
// 네 칸은 겉모습뿐이고 실제 입력란은 #pin 하나다. 붙여넣기·지우기·비밀번호 관리자·E2E(#pin)가 그대로 동작한다
// 숫자가 아닌 글자는 버리고 4자리까지만 받는다
export function PinBoxes(props: {
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  describedBy?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <div className="relative">
      <div aria-hidden="true" className="grid grid-cols-4 gap-2.5">
        {[0, 1, 2, 3].map((i) => {
          const current = focused && i === Math.min(props.value.length, 3);
          return (
            <span
              key={i}
              className={`flex h-14 items-center justify-center rounded-field border text-2xl font-extrabold transition-colors ${
                props.invalid
                  ? "border-danger bg-paper text-danger"
                  : current
                    ? "border-2 border-blue bg-paper"
                    : "border-line bg-bg"
              }`}
            >
              {i < props.value.length ? "•" : ""}
            </span>
          );
        })}
      </div>
      <input
        id="pin"
        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={4}
        autoComplete="off"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        aria-invalid={props.invalid ? true : undefined}
        aria-describedby={props.describedBy}
      />
    </div>
  );
}
