"use client";

import { createContext, useContext } from "react";

// 사이드바 「내 참여 정보」 카드의 제출 상태 자리. 시간표(AvailabilityBoard)가 제출 상태 글자를 여기로 보낸다(createPortal)
// 값이 있으면 시간표는 약속 요약 카드를 그리지 않는다(요약은 사이드바 「약속 일정」). 사이드바가 없는 화면에서는 null
export const SidebarSlotContext = createContext<HTMLElement | null>(null);

export function useSidebarSlot(): HTMLElement | null {
  return useContext(SidebarSlotContext);
}
