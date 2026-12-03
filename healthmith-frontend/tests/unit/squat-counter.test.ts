import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { Landmark } from "@/lib/healthmith/pose-counter";
import { hipHeightRatio, SquatCounter } from "@/lib/healthmith/squat-counter";
import checks from "../../datasets/pose/repetition-checks.json";

// 상태 머신 검사용 합성 자세. 실제 운동의 안전·합격 기준이 아니다.
type Leg = { hip: [number, number, number]; knee: [number, number, number]; ankle: [number, number, number] };
const STAND: Leg = { hip: [0, 0, 0], knee: [0, 0.45, 0.02], ankle: [0, 0.9, 0] };
const DEEP: Leg = { hip: [0, 0.3215, 0], knee: [0, 0.6107, 0.3447], ankle: [0, 0.9, 0] };
// 무릎 각도는 깊게 나오지만 엉덩이는 거의 내려가지 않은 자세(깊이 추정 오차를 흉내 낸 값).
const KNEE_ONLY: Leg = { hip: [0, 0, 0], knee: [0, 0.05, 0.2], ankle: [0, 0.9, 0] };

function body(leg: Leg | null): Landmark[] {
  const points: Landmark[] = [];
  if (!leg) return points;
  const put = (i: number, [x, y, z]: [number, number, number], dx: number) => { points[i] = { x: x + dx, y, z, visibility: 1, in_frame: true }; };
  for (const [dx, [h, k, a]] of [[0, [23, 25, 27]], [0.2, [24, 26, 28]]] as const) { put(h, leg.hip, dx); put(k, leg.knee, dx); put(a, leg.ankle, dx); }
  return points;
}
function run(counter: SquatCounter, legs: (Leg | null)[], start = 0) {
  return legs.map((leg, i) => counter.update(body(leg), start + i * 100).completed).filter(Boolean).length;
}
const rep = [STAND, STAND, STAND, DEEP, DEEP, DEEP, STAND, STAND, STAND];

describe("스쿼트 판정 후보 squat-knee-hip-1-candidate", () => {
  it("엉덩이 높이 비율은 선 자세에서 1에 가깝고 깊이 앉으면 낮아진다", () => {
    expect(hipHeightRatio(body(STAND))).toBeGreaterThan(0.95);
    expect(hipHeightRatio(body(DEEP))).toBeLessThan(0.7);
    expect(hipHeightRatio(body(null))).toBeNull();
  });
  it("선 자세 → 앉음 → 선 자세를 한 번 센다", () => {
    expect(run(new SquatCounter(), rep)).toBe(1);
  });
  it("무릎 각도만 깊고 엉덩이가 내려가지 않으면 세지 않는다", () => {
    expect(run(new SquatCounter(), [STAND, STAND, STAND, KNEE_ONLY, KNEE_ONLY, KNEE_ONLY, STAND, STAND, STAND])).toBe(0);
  });
  it("앉은 상태에서 추적이 끊기면 그 왕복은 버리고, 다음 완전한 왕복부터 센다", () => {
    const counter = new SquatCounter();
    expect(run(counter, [STAND, STAND, STAND, DEEP, DEEP, null, null, null, null, STAND, STAND, STAND])).toBe(0);
    expect(run(counter, rep, 2000)).toBe(1);
  });
});

type Point = [number, number, number, number, 0 | 1];
type Dataset = { clips: { id: string; frames: [number, Point[]][] }[] };
const clips = new Map((["mendeley", "demo"] as const).flatMap((name) => {
  const file = new URL(`../../datasets/pose/${name}-landmarks.json.gz`, import.meta.url);
  return (JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as Dataset).clips.map(({ id, frames }) => [id, frames] as const);
}));

describe("기존 측면·시범 좌표 회귀 (정면 검증이 아니다)", () => {
  it.each(checks)("$id의 수동 횟수를 재현한다", ({ id, start_ms, end_ms, repetitions }) => {
    const frames = clips.get(id);
    if (!frames) throw new Error(`클립이 없습니다: ${id}`);
    const counter = new SquatCounter();
    let counted = 0;
    for (const [time, points] of frames.filter(([t]) => t >= start_ms && t < end_ms)) {
      const landmarks: Landmark[] = [];
      points.forEach(([x, y, z, visibility, inFrame], i) => { landmarks[11 + i] = { x, y, z, visibility, in_frame: inFrame === 1 }; });
      if (counter.update(landmarks, time).completed) counted++;
    }
    expect(counted).toBe(repetitions);
  });
});
