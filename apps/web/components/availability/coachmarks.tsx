"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { lockBodyScroll } from "@/lib/ui/scroll-lock";

// 사용법 안내(약속행 코치마크): 화면을 어둡게 덮고 설명할 버튼만 밝게 비춘 뒤, 그 옆에 설명 카드를 띄운다.
// zeus 화면에 맞춘 단계 — 드래그 버튼·시간표·표시 단위·모두의 시간 탭·제출 버튼.
// 대상([data-coachmark])이 화면에 없는 단계(예: 마우스 기기의 드래그 버튼)는 건너뛴다.
// 처음 들어오면 한 번 자동으로 뜨고(availability-board, 참여자·기기별 기억), 그 뒤로는 도구 줄의 「?」(사용법)를 눌렀을 때만

export type CoachStep = { target: string; title: string; description: string; extra?: ReactNode };

type Placement = {
  left: number;
  top: number;
  width: number;
  arrow: { left: number; top: number } | null;
  spot: { left: number; top: number; width: number; height: number } | null;
};

export function Coachmarks({ steps, onClose }: { steps: CoachStep[]; onClose: () => void }) {
  // 열 때 화면에 있는 대상만 남긴다. 처음 들어오며 자동으로 열릴 때는 시간표가 같은 순간에 그려지므로 한 프레임 뒤에 찾는다
  const [shown, setShown] = useState<CoachStep[] | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      setShown(steps.filter((s) => document.querySelector(`[data-coachmark="${s.target}"]`))),
    );
    return () => cancelAnimationFrame(frame);
  }, [steps]);
  const [step, setStep] = useState(0);
  if (!shown || shown.length === 0) return null;
  return <CoachDialog steps={shown} step={step} onStep={setStep} onClose={onClose} />;
}

function CoachDialog({
  steps,
  step,
  onStep,
  onClose,
}: {
  steps: CoachStep[];
  step: number;
  onStep: (step: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const maskId = useId();
  const titleId = useId();
  const descId = useId();
  const [place, setPlace] = useState<Placement | null>(null);
  const content = steps[step];
  const last = step === steps.length - 1;

  // 모달로 열고(뒤 화면 조작·스크롤 막기), 닫으면 연 버튼으로 포커스를 돌려준다
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const opener = document.activeElement;
    node.showModal();
    const unlock = lockBodyScroll();
    return () => {
      node.close();
      unlock();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    const target = document.querySelector<HTMLElement>(`[data-coachmark="${content.target}"]`);
    const panel = card.current;
    if (!target || !panel) return;
    const vh0 = window.visualViewport?.height ?? window.innerHeight;
    const b0 = target.getBoundingClientRect();
    // 시간표는 위쪽 몇 줄만 비추므로 머리가 보이게, 나머지는 화면 가운데로
    if (content.target === "grid") {
      if (b0.top < 80 || b0.top > vh0 - 260)
        window.scrollBy({ top: b0.top - 120, behavior: "instant" });
    } else if (b0.top < 16 || b0.bottom > vh0 - 16) {
      target.scrollIntoView({ block: "center", behavior: "instant" });
    }

    const measure = () => {
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const cardWidth = Math.min(vw < 360 ? 240 : 264, vw - 32);
      panel.style.width = `${cardWidth}px`;
      const cardHeight = panel.getBoundingClientRect().height;
      const b = target.getBoundingClientRect();
      const dock = document.querySelector("[data-drag-dock]")?.getBoundingClientRect().top ?? vh;
      const bottom = vh - 16;
      const alignRight = b.left + b.width / 2 > vw / 2;
      const left = Math.max(
        16,
        Math.min(alignRight ? b.right - cardWidth : b.left, vw - cardWidth - 16),
      );
      const spotTop = Math.max(8, b.top - 6);
      const spotBottom = Math.min(
        bottom,
        b.bottom + 6,
        content.target === "grid" ? Math.min(spotTop + 132, dock - 8) : Infinity,
      );
      const below = spotBottom + 18;
      const above = spotTop - cardHeight - 18;
      const preferAbove = content.target === "submit";
      const top =
        preferAbove && above >= 16
          ? above
          : below + cardHeight <= bottom
            ? below
            : above >= 16
              ? above
              : Math.max(16, bottom - cardHeight);
      const spotLeft = Math.max(8, b.left - 6);
      const spotRight = Math.min(vw - 8, b.right + 6);
      const has = spotBottom > spotTop && spotRight > spotLeft;
      const arrowLeft = Math.max(
        left + 22,
        Math.min((spotLeft + spotRight) / 2, left + cardWidth - 22),
      );
      setPlace({
        left,
        top,
        width: cardWidth,
        arrow: has
          ? { left: arrowLeft - 6, top: (top >= spotBottom ? top : top + cardHeight) - 6 }
          : null,
        spot: has
          ? {
              left: spotLeft,
              top: spotTop,
              width: spotRight - spotLeft,
              height: spotBottom - spotTop,
            }
          : null,
      });
    };
    measure();
    const frame = requestAnimationFrame(() => next.current?.focus({ preventScroll: true }));
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(target);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [content.target]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-coachmarks
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-transparent p-0 text-text backdrop:bg-transparent"
    >
      <svg aria-hidden="true" className="pointer-events-none fixed inset-0 h-full w-full">
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <rect width="100%" height="100%" fill="white" />
            {place?.spot && (
              <rect
                x={place.spot.left}
                y={place.spot.top}
                width={place.spot.width}
                height={place.spot.height}
                rx="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="#182237"
          fillOpacity="0.66"
          mask={`url(#${maskId})`}
        />
        {place?.spot && (
          <rect
            x={place.spot.left}
            y={place.spot.top}
            width={place.spot.width}
            height={place.spot.height}
            rx="12"
            fill="none"
            stroke="white"
            strokeWidth="3"
          />
        )}
      </svg>
      {place?.arrow && (
        <div
          aria-hidden="true"
          style={place.arrow}
          className="pointer-events-none fixed size-3 rotate-45 bg-paper transition-[left,top] duration-200 motion-reduce:transition-none"
        />
      )}
      <div
        ref={card}
        style={
          place
            ? { left: place.left, top: place.top, width: place.width }
            : { visibility: "hidden" }
        }
        className="fixed max-h-[calc(100dvh-32px)] overflow-y-auto rounded-2xl bg-paper p-4 shadow-[0_8px_24px_rgb(16_25_43/0.14)] transition-[left,top] duration-200 motion-reduce:transition-none"
      >
        <div className="mb-2 flex justify-between gap-3 text-[11px] font-bold text-blue">
          <span>사용법</span>
          <span>
            {step + 1} / {steps.length}
          </span>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h2
            id={titleId}
            className="text-base leading-snug font-extrabold tracking-tight break-keep"
          >
            {content.title}
          </h2>
          <p id={descId} className="mt-2 text-[13px] leading-relaxed text-sub break-keep">
            {content.description}
          </p>
          {content.extra && <div className="mt-3">{content.extra}</div>}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="-ml-2 min-h-11 px-2 text-xs font-bold text-sub"
          >
            건너뛰기
          </button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => onStep(step - 1)}
                className="min-h-11 min-w-11 rounded-control bg-bg px-2 text-xs font-bold text-sub"
              >
                이전
              </button>
            )}
            <button
              ref={next}
              type="button"
              onClick={() => (last ? onClose() : onStep(step + 1))}
              className="min-h-11 min-w-15 rounded-control bg-blue px-3 text-xs font-bold text-white hover:bg-ink"
            >
              {last ? "시작하기" : "다음"}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
