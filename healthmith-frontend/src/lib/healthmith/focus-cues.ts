/**
 * 운동별 내재적 초점(Internal Focus) 안내. 자세 지시가 아니라 근육이 늘어나고 조여지는 감각을 말한다(US-02).
 * 서버 운동 목록의 exercise_id를 키로 쓴다. AI가 만들지 않는 고정 문구다.
 */
export type FocusCue = { down: string; up: string };

const PUSH_UP: FocusCue = {
  down: "가슴이 양옆으로 늘어나는 느낌",
  up: "가슴과 팔 뒤쪽이 조여지는 느낌",
};

const CUES: Record<string, FocusCue> = {
  push_up_knee: PUSH_UP,
  push_up_standard: PUSH_UP,
  squat_bodyweight: {
    down: "엉덩이와 허벅지 앞쪽이 늘어나며 버티는 느낌",
    up: "허벅지 앞쪽과 엉덩이가 조여지는 느낌",
  },
};

export const focusCueFor = (exerciseId: string): FocusCue | null => CUES[exerciseId] ?? null;
