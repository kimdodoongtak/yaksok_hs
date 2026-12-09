import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// 약속행 글꼴 (yaksok_hs와 같은 파일·굵기). 라이선스: app/fonts/NanumSquareRound-LICENSE.txt
const nanumRound = localFont({
  src: [
    { path: "./fonts/NanumSquareRoundR.woff2", weight: "400", style: "normal" },
    { path: "./fonts/NanumSquareRoundB.woff2", weight: "700", style: "normal" },
    { path: "./fonts/NanumSquareRoundEB.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-nanum-square-round",
  display: "swap",
});

// 후보 티켓 숫자(시간·인원·순위 도장) 타자기 글꼴. 라이선스: app/fonts/CourierPrime-LICENSE.txt (SIL OFL 1.1)
const courierPrime = localFont({
  src: [{ path: "./fonts/CourierPrime-Bold.ttf", weight: "700", style: "normal" }],
  variable: "--font-courier-prime",
  display: "swap",
});

export const metadata: Metadata = {
  title: "약속행",
  description: "링크 하나로 여러 사람이 함께 가능한 시간을 찾아요",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`h-full antialiased ${nanumRound.variable} ${courierPrime.variable}`}
    >
      <body className="flex min-h-dvh flex-col">{children}</body>
    </html>
  );
}
