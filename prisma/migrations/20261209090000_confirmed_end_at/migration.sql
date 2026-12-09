-- 약속행: 방장이 이어진 후보 폭 안에서 확정 끝 시각도 고른다(최소 소요 시간보다 길게 가능)
-- 이 칸 이전에 확정된 약속은 NULL로 두고, 읽을 때 시작 + 소요 시간으로 계산한다
ALTER TABLE "promises" ADD COLUMN "confirmed_end_at" TIMESTAMPTZ(3);

-- 끝이 있으면 시작도 있고 끝 > 시작
ALTER TABLE promises ADD CONSTRAINT ck_promise_confirmed_end_at
  CHECK (confirmed_end_at IS NULL OR (confirmed_start_at IS NOT NULL AND confirmed_end_at > confirmed_start_at));
