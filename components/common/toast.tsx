"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// 잠깐 떴다가 저절로 사라지는 알림 (약속행). 「제출했어요」와 같은 모양으로 확인만 하면 되는 안내를 모두 이걸로 띄운다.
// 화면에 계속 남아야 하는 안내(입력 오류, 방장 경고처럼 무언가 해야 하는 것)는 Notice를 그대로 쓴다
export type ToastTone = "info" | "attention";
export type ToastItem = { id: number; text: string; tone: ToastTone };

// 주의 안내는 글이 길어서 조금 더 오래 보여 준다
const TOAST_MS: Record<ToastTone, number> = { info: 2600, attention: 6000 };

export const OFFLINE_TEXT = "네트워크 연결이 불안정해요. 다시 연결되면 자동으로 업데이트돼요";
export const ONLINE_AGAIN_TEXT = "다시 연결됐어요.";

let seq = 0;

export function useToast() {
  const [toast, setToast] = useState<ToastItem | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS[toast.tone]);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const show = useCallback((text: string, tone: ToastTone = "info") => {
    seq += 1;
    setToast({ id: seq, text, tone });
  }, []);
  const clear = useCallback(() => setToast(null), []);
  return { toast, show, clear };
}

// 연결이 끊기면 「네트워크 연결이 불안정해요」, 다시 붙으면 「다시 연결됐어요」를 한 번씩 띄운다
export function useOfflineToast(offline: boolean, show: (text: string, tone?: ToastTone) => void) {
  const was = useRef(offline);
  useEffect(() => {
    if (offline === was.current) return;
    was.current = offline;
    show(offline ? OFFLINE_TEXT : ONLINE_AGAIN_TEXT, offline ? "attention" : "info");
  }, [offline, show]);
}

// 알림 알약 하나. 누르면 바로 닫힌다
export function ToastPill({ toast, onClose }: { toast: ToastItem; onClose: () => void }) {
  return (
    <p
      role="status"
      onClick={onClose}
      style={{ animationDuration: `${TOAST_MS[toast.tone]}ms` }}
      className="pointer-events-auto flex max-w-[22rem] animate-[toast_2.6s_ease-in-out_forwards] cursor-default items-center gap-2 rounded-2xl bg-text/92 px-4 py-2.5 text-sm leading-snug font-medium text-white shadow-[0_8px_24px_rgb(31_43_67/0.22)] backdrop-blur-sm"
    >
      <span
        aria-hidden="true"
        className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-black ${
          toast.tone === "attention" ? "bg-[#ffcf5c] text-text" : "bg-blue text-white"
        }`}
      >
        {toast.tone === "attention" ? "!" : "✓"}
      </span>
      <span>{toast.text}</span>
    </p>
  );
}

// 화면 아래 가운데에 떠 있는 알림. lifted면 시간 입력 바닥 막대 위로 올린다
export function FloatingToast({
  toast,
  onClose,
  lifted = false,
}: {
  toast: ToastItem | null;
  onClose: () => void;
  lifted?: boolean;
}) {
  if (!toast) return null;
  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${
        lifted
          ? "bottom-[calc(8.5rem+env(safe-area-inset-bottom))]"
          : "bottom-[max(1.5rem,env(safe-area-inset-bottom))]"
      }`}
    >
      <ToastPill key={toast.id} toast={toast} onClose={onClose} />
    </div>
  );
}
