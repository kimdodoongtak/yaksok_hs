"use client";

import { createContext, useContext, type ReactNode } from "react";

// 사이드바 「내 참여 정보」 카드의 제출 상태 자리. 시간표(AvailabilityBoard)가 제출 상태 글자를 여기로 보낸다(createPortal)
// 값이 있으면 시간표는 약속 요약 카드를 그리지 않는다(요약은 사이드바 「약속 일정」). 사이드바가 없는 화면에서는 null
export const SidebarSlotContext = createContext<HTMLElement | null>(null);

export function useSidebarSlot(): HTMLElement | null {
  return useContext(SidebarSlotContext);
}

// 좁은 화면에서 사이드바 서랍을 여는 버튼. 시간표가 탭 줄 왼쪽에 그린다(약속행 ☰ 자리). 넓은 화면·사이드바 없는 화면은 null
export const SideToggleContext = createContext<ReactNode>(null);

export function useSideToggle(): ReactNode {
  return useContext(SideToggleContext);
}

// 사이드바 참여자를 누르면 시간표가 그 사람이 고른 시간(읽기 전용)을 보여 준다(약속행).
// person = 보고 있는 참여자 id, null이면 탭(내 시간·모두의 시간) 그대로
export type PersonView = { person: string | null; setPerson: (id: string | null) => void };
export const PersonViewContext = createContext<PersonView | null>(null);

export function usePersonView(): PersonView | null {
  return useContext(PersonViewContext);
}

// 서랍(좁은 화면 사이드바) 닫기. 사이드바 안에서 시간표를 바꾸는 동작(참여자 누르기) 뒤에 부른다
export const SideCloseContext = createContext<() => void>(() => {});

export function useSideClose(): () => void {
  return useContext(SideCloseContext);
}

// 마감 뒤 방장이 모두의 시간 ★ 칸 말풍선에서 바로 확정을 고른다(약속행). 후보 패널이 받아 확정 창을 연다
// pickStart = 누른 칸을 품는 가장 이른 시작. 확정 창은 이어진 구간 전체가 기본이라 지금은 참고용. 확정할 수 없는 화면은 null
export type GridConfirmPick = {
  startAt: string;
  latestStartAt: string;
  endAt: string;
  availableParticipantCount: number;
  pickStart: string;
};
export const ConfirmPickContext = createContext<((pick: GridConfirmPick) => void) | null>(null);

export function useConfirmPick(): ((pick: GridConfirmPick) => void) | null {
  return useContext(ConfirmPickContext);
}
