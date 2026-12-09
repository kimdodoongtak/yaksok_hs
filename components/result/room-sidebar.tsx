"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/components/common/ui";
import { lockBodyScroll } from "@/lib/ui/scroll-lock";
import { useNarrow } from "@/components/availability/media";
import { SideCloseContext, SideToggleContext } from "./sidebar-slot";

// 시간 입력 화면 배치 (약속행 사이드바, context/hs-skin-plan.md 8단계)
// - 넓은 화면(lg 64rem 이상): 왼쪽 사이드바 + 오른쪽 시간표
// - 좁은 화면: 사이드바는 왼쪽 밖에 숨겨 두고, 시간표 탭 줄 왼쪽의 ☰ 버튼(이름 「약속 정보」)을 누르면 밀려 나온다
// 사이드바 안 내용(방장 메뉴·명단·내 참여)은 한 번만 그린다 — 화면 폭이 바뀌어도 입력 중인 상태가 유지된다
export function RoomSidebarLayout({
  side,
  subtitle,
  children,
}: {
  side: ReactNode;
  subtitle: string; // 서랍 제목 아래 한 줄(닉네임 · 역할)
  children: ReactNode;
}) {
  const narrow = useNarrow();
  const [opened, setOpen] = useState(false);
  const tabRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const drawer = narrow;
  const open = drawer && opened; // 넓은 화면으로 바뀌면 서랍 상태는 쓰지 않는다
  const shown = !drawer || open;

  // 서랍이 열려 있는 동안: Esc로 닫기, 뒤 화면 스크롤 막기, 열면 닫기 버튼으로 포커스
  useEffect(() => {
    if (!drawer || !open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // 서랍 위에 확인 창이 떠 있으면 Esc는 그 창만 닫는다(맨 위 한 겹만). 창이 Esc를 받아 먼저 닫히면
      // (실제 키 입력은 리스너 사이에 화면이 갱신돼) 창이 이미 사라졌으므로 처리됐다는 표시로 거른다
      if (e.defaultPrevented) return;
      if (document.querySelector('[role="alertdialog"], [role="dialog"]')) return;
      setOpen(false);
      tabRef.current?.focus();
    };
    const unlock = lockBodyScroll(); // 여러 겹(확인 창 등)과 함께 써도 다 닫히면 풀린다
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unlock();
    };
  }, [drawer, open]);

  // 닫기: 키보드(Esc)만 ☰ 버튼으로 포커스를 돌려준다. 손가락·마우스로 닫으면 테두리가 남지 않게 돌려주지 않는다
  function close() {
    setOpen(false);
  }

  // 서랍 여는 버튼: 글자 없이 둥근 네모 + ☰ 아이콘. 이름(「약속 정보」)은 화면 낭독기용
  const toggle = drawer ? (
    <button
      ref={tabRef}
      type="button"
      aria-label="약속 정보"
      aria-expanded={open}
      aria-controls="room-side"
      onClick={() => setOpen(true)}
      className={`flex size-10 shrink-0 items-center justify-center rounded-xl bg-paper text-sub shadow-[0_1px_6px_rgb(31_43_67/0.08)] hover:text-ink ${FOCUS_RING}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <path d="M4 6h12M4 10h12M4 14h8" />
      </svg>
    </button>
  ) : null;

  return (
    <div className="mx-auto max-w-page lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      {drawer && open && (
        <div aria-hidden="true" className="fixed inset-0 z-40 bg-scrim" onClick={close} />
      )}

      <aside
        id="room-side"
        aria-label="약속 정보"
        inert={!shown}
        className={
          drawer
            ? `fixed inset-y-0 left-0 z-50 w-[min(88vw,22rem)] overflow-y-auto overscroll-contain bg-[#edf1fa] px-4 pt-5 pb-8 shadow-dialog transition-transform duration-300 ease-out @container ${
                open ? "translate-x-0" : "-translate-x-full"
              }`
            : "sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto pb-2 @container"
        }
      >
        {drawer && (
          <div className="mb-5 flex items-start justify-between gap-3 px-1">
            <div>
              <p className="text-2xl font-extrabold">약속 정보</p>
              <p className="mt-1 text-sm text-sub">{subtitle}</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label="약속 정보 닫기"
              onClick={close}
              className={`flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-paper text-text hover:bg-faint ${FOCUS_RING}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="m4 4 8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
        )}
        <SideCloseContext.Provider value={close}>
          <div className="flex flex-col gap-4">{side}</div>
        </SideCloseContext.Provider>
      </aside>

      <div className="min-w-0">
        <SideToggleContext.Provider value={toggle}>{children}</SideToggleContext.Provider>
      </div>
    </div>
  );
}
