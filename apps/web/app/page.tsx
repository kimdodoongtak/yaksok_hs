import { CreatePromiseButton } from "@/components/create-promise/create-promise-button";
import { PageShell } from "@/components/common/ui";

// 약속행 홈 티켓 (yaksok_hs 「home-ticket」): 파란 띠 → 본문 → 점선 아래 바코드
// 문구·버튼(새 약속 만들기)·동작은 zeus 그대로다
export default function Home() {
  return (
    <PageShell>
      <div className="mx-auto max-w-card sm:mt-[6vh]">
        <section
          aria-labelledby="home-title"
          className="overflow-hidden rounded-card border border-line bg-paper shadow-[0_8px_24px_#1f2b4308]"
        >
          <p className="bg-blue px-5 py-3.5 text-[10px] font-bold tracking-[0.1em] text-white">
            YAKSOK / MEETING PASS
          </p>
          <div className="px-[22px] py-7">
            <p className="text-xs text-sub">함께 만날 시간을 정해요</p>
            <h1 id="home-title" className="mt-2.5 mb-5 text-[27px] leading-snug">
              우리 언제 만날까요?
            </h1>
            <p className="text-sm leading-7 break-keep text-sub">
              링크 하나로 모두가 가능한 시간을 함께 찾아요.
            </p>
            <div className="mt-6">
              <CreatePromiseButton />
            </div>
          </div>
          <footer
            aria-hidden="true"
            className="flex items-center justify-between border-t border-dashed border-line px-[22px] py-5 text-[10px] text-blue"
          >
            <span>SEE YOU SOON</span>
            <i className="block h-6 w-[100px] bg-[repeating-linear-gradient(90deg,var(--color-text)_0_1px,transparent_1px_3px,var(--color-text)_3px_5px,transparent_5px_7px)]" />
          </footer>
        </section>
        <p className="mt-6 text-center text-sm leading-6 break-keep text-sub">
          초대받았다면 전달받은 링크를 열어 참여해 주세요.
        </p>
      </div>
    </PageShell>
  );
}
