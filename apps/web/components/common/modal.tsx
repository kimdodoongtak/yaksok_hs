"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { modalKeyAction, shouldCloseOnBackdrop } from "@/lib/ui/modal";
import { lockBodyScroll } from "@/lib/ui/scroll-lock";
import { Button } from "./ui";

// 공통 확인 창 (029 19-1, Figma Dialogs: ConfirmScheduleDialog·DialogHeader)
// - 약속행 모양(사용자 선택 A): 위에 동그란 아이콘, 가운데 정렬, 큰 확인 버튼 아래 글자만 있는 「돌아가기」. ✕ 버튼은 뺐다
// - 화면 가운데, 폭 540px, 모서리 20px, 그림자, 덮개(#202b3c 28%)
// - 열릴 때 취소 버튼으로 포커스를 옮기고, 닫힐 때 연 버튼으로 돌려준다. Tab은 창 안에서만 돈다
// - 바깥 클릭·Esc·✕·취소 버튼으로 닫는다. 요청 중(busy)에는 모두 막는다(lib/ui/modal.ts)
// - 열고 닫기는 부모가 open으로 정한다. 확인 결과(요청)는 부모가 처리하고 busy를 넘긴다

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busyLabel,
  cancelLabel = "돌아가기",
  tone = "default",
  icon,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children?: ReactNode; // 본문(안내 문구·후보 상자 등)
  confirmLabel: string;
  busyLabel: string;
  cancelLabel?: string;
  tone?: "default" | "danger"; // danger: 아이콘·확인 버튼 빨강(Figma DialogHeader Destructive)
  icon?: DialogIcon; // 없으면 기본 창은 체크, 위험 창은 느낌표
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <ModalFrame
      title={title}
      tone={tone}
      icon={icon ?? (tone === "danger" ? "alert" : "check")}
      busy={busy}
      onClose={onClose}
      actions={
        <div className="grid gap-1">
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            className="h-12 text-[15px]"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? busyLabel : confirmLabel}
          </Button>
          <Button
            variant="ghost"
            className="h-12 text-[15px]"
            disabled={busy}
            onClick={onClose}
            data-autofocus
          >
            {cancelLabel}
          </Button>
        </div>
      }
      error={error ?? null}
    >
      {children}
    </ModalFrame>
  );
}

export type DialogIcon = "check" | "alert" | "clock" | "calendar" | "logout";

// 동그란 아이콘 안의 선 그림 (24×24, 2px 선)
const ICON_PATH: Record<DialogIcon, ReactNode> = {
  check: <path d="M5 12.5 10 17.5 19 7.5" />,
  alert: (
    <>
      <path d="M12 6v8" />
      <path d="M12 18.5v.01" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14" rx="3" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
      <path d="m9 14.5 2 2 4-4" />
    </>
  ),
  logout: (
    <>
      <path d="M10 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" />
      <path d="M14 8l4 4-4 4M18 12H9" />
    </>
  ),
};

function ModalFrame({
  title,
  tone,
  icon,
  busy,
  onClose,
  actions,
  error,
  children,
}: {
  title: string;
  tone: "default" | "danger";
  icon: DialogIcon;
  busy: boolean;
  onClose: () => void;
  actions: ReactNode;
  error: string | null;
  children: ReactNode;
}) {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOnBackdrop = useRef(false);
  // 이벤트 처리기에서 최신 값을 읽는다(렌더 중에는 읽지 않는다)
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    busyRef.current = busy;
    onCloseRef.current = onClose;
  }, [busy, onClose]);

  // 열릴 때: 연 요소를 기억하고 취소 버튼(없으면 창)으로 포커스를 옮긴다. 배경 스크롤을 막는다
  // 닫힐 때: 연 요소가 아직 화면에 있으면 포커스를 돌려준다
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const target = panel?.querySelector<HTMLElement>("[data-autofocus]") ?? panel;
    target?.focus();
    const unlock = lockBodyScroll(); // 여러 겹(서랍 등)과 함께 써도 다 닫히면 풀린다
    return () => {
      unlock();
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);

  // 요청이 시작되면 누른 버튼이 막혀 포커스가 창 밖으로 빠진다. 창에 붙잡아 둔다
  useEffect(() => {
    const panel = panelRef.current;
    if (busy && panel && !panel.contains(document.activeElement)) panel.focus();
  }, [busy]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const panel = panelRef.current;
      if (!panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const action = modalKeyAction({
        key: event.key,
        shiftKey: event.shiftKey,
        busy: busyRef.current,
        focusIndex: items.indexOf(document.activeElement as HTMLElement),
        focusableCount: items.length,
      });
      if (action.kind === "close") {
        event.preventDefault();
        onCloseRef.current();
      } else if (action.kind === "focus") {
        event.preventDefault();
        (action.index === -1 ? panel : items[action.index])?.focus();
      } else if (event.key === "Escape") {
        event.preventDefault(); // 요청 중 Esc: 아무것도 하지 않는다
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4"
      onPointerDown={(e) => {
        pressedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const close = shouldCloseOnBackdrop({
          busy,
          pressedOnBackdrop: pressedOnBackdrop.current,
          releasedOnBackdrop: e.target === e.currentTarget,
        });
        pressedOnBackdrop.current = false;
        if (close) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        aria-busy={busy}
        tabIndex={-1}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-dialog overflow-y-auto rounded-card bg-paper px-6 pt-7 pb-4 text-center shadow-dialog outline-none"
      >
        <span
          aria-hidden="true"
          className={`mx-auto mb-4 flex size-14 items-center justify-center rounded-full ${tone === "danger" ? "bg-danger/10 text-danger" : "bg-blue-soft text-blue"}`}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-7"
            fill="none"
            stroke="currentColor"
            strokeWidth={tone === "danger" ? 2.6 : 2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {ICON_PATH[icon]}
          </svg>
        </span>
        <h2 id={`${id}-title`} className="text-xl leading-snug font-bold text-text">
          {title}
        </h2>
        <div id={`${id}-body`} className="mt-2 space-y-3 leading-relaxed text-balance text-sub">
          {children}
        </div>
        <div className="mt-6">{actions}</div>
        {error && (
          <p role="alert" className="mt-2 mb-2 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
