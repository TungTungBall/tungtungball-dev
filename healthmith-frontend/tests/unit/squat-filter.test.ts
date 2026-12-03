import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { jointAngle, type Landmark } from "@/lib/healthmith/pose-counter";
import { hipHeightRatio, SQUAT_FILTER, SQUAT_HIP_DEPTH, SQUAT_KNEE_RULE, SquatCounter, squatFrameEvidence } from "@/lib/healthmith/squat-counter";

// 거름 조건 검사용 합성 자세. 실제 운동의 안전·합격 기준이 아니다. 월드 좌표의 y는 아래가 +다.
type V = [number, number, number];
type Leg = { hip: V; knee: V; ankle: V };
type Pose = { left: Leg; right: Leg; shoulder?: [V, V]; wrist?: [V, V] };
const leg = (x: number, hip: V, knee: V, ankle: V): Leg => ({ hip: [x + hip[0], hip[1], hip[2]], knee: [x + knee[0], knee[1], knee[2]], ankle: [x + ankle[0], ankle[1], ankle[2]] });
const STAND_LEG = (x: number) => leg(x, [0, 0, 0], [0, 0.45, 0.02], [0, 0.9, 0]);
const DEEP_LEG = (x: number) => leg(x, [0, 0.3215, 0], [0, 0.6107, 0.3447], [0, 0.9, 0]);
const upright = (hipY: number): Pick<Pose, "shoulder" | "wrist"> => ({ shoulder: [[-0.18, hipY - 0.5, 0], [0.18, hipY - 0.5, 0]], wrist: [[-0.18, hipY - 0.45, 0.5], [0.18, hipY - 0.45, 0.5]] });
const STAND: Pose = { left: STAND_LEG(-0.1), right: STAND_LEG(0.1), ...upright(0) };
const SQUAT: Pose = { left: DEEP_LEG(-0.1), right: DEEP_LEG(0.1), shoulder: [[-0.18, 0.3215 - 0.383, 0.321], [0.18, 0.3215 - 0.383, 0.321]], wrist: [[-0.18, 0, 0.8], [0.18, 0, 0.8]] };
// 왼무릎만 높이 든 자세(제자리 걷기). 왼무릎 각도와 엉덩이 높이 비율은 기존 두 조건을 통과한다.
const HIGH_KNEE: Pose = { left: leg(-0.1, [0, 0, 0], [0, 0.1, 0.44], [0, 0.45, 0.3]), right: STAND_LEG(0.1), ...upright(0) };
// 뒤로 런지. 두 무릎이 모두 굽혀지지만 두 발이 앞뒤로 벌어진다.
const LUNGE: Pose = { left: DEEP_LEG(-0.1), right: leg(0.1, [0, 0.3215, 0], [0, 0.75, -0.35], [0, 0.8, -0.85]), ...upright(0.3215) };
// 쪼그려 앉아 바닥을 짚은 자세. 손목이 발목보다 낮다.
const FLOOR_TOUCH: Pose = { ...SQUAT, wrist: [[-0.18, 0.95, 0.5], [0.18, 0.95, 0.5]] };
// 다리는 앉은 자세와 같고 상체가 거의 수평으로 엎드린 자세. 손은 바닥에 닿지 않는다.
const PRONE: Pose = { ...SQUAT, shoulder: [[-0.18, 0.3215 - 0.05, 0.5], [0.18, 0.3215 - 0.05, 0.5]], wrist: [[-0.18, 0.5, 0.7], [0.18, 0.5, 0.7]] };
// 무릎을 편 채 허리를 숙여 바닥을 짚은 자세. 무릎을 굽히지 않으므로 그 자체로는 세지 않는다.
const FOLD: Pose = { ...STAND, shoulder: [[-0.18, -0.05, 0.5], [0.18, -0.05, 0.5]], wrist: [[-0.18, 0.95, 0.4], [0.18, 0.95, 0.4]] };

function landmarks(pose: Pose | null): Landmark[] {
  const points: Landmark[] = [];
  if (!pose) return points;
  const put = (i: number, [x, y, z]: V) => { points[i] = { x, y, z, visibility: 1, in_frame: true }; };
  for (const [l, [h, k, a]] of [[pose.left, [23, 25, 27]], [pose.right, [24, 26, 28]]] as const) { put(h, l.hip); put(k, l.knee); put(a, l.ankle); }
  if (pose.shoulder) { put(11, pose.shoulder[0]); put(12, pose.shoulder[1]); }
  if (pose.wrist) { put(15, pose.wrist[0]); put(16, pose.wrist[1]); }
  return points;
}
const legsOnly = (pose: Pose): Pose => ({ left: pose.left, right: pose.right });
function run(counter: SquatCounter, poses: (Pose | null)[], start = 0) {
  return poses.map((pose, i) => counter.update(landmarks(pose), start + i * 100).completed).filter(Boolean).length;
}
const rep = (bottom: Pose) => [STAND, STAND, STAND, bottom, bottom, bottom, STAND, STAND, STAND];
const leftKnee = (pose: Pose) => { const p = landmarks(pose); return jointAngle(p[23], p[25], p[27])!; };

describe("스쿼트 거름 조건 squat-knee-hip-2-candidate", () => {
  it("전신이 보이는 정상 스쿼트는 센다", () => {
    const counter = new SquatCounter();
    expect(run(counter, rep(SQUAT))).toBe(1);
    expect(counter.lastRejection).toBeNull();
  });
  it("한쪽 무릎만 드는 동작은 기존 두 조건을 통과해도 세지 않는다", () => {
    expect(leftKnee(HIGH_KNEE)).toBeLessThanOrEqual(SQUAT_KNEE_RULE.contracted_angle);
    expect(hipHeightRatio(landmarks(HIGH_KNEE))).toBeLessThanOrEqual(SQUAT_HIP_DEPTH);
    const counter = new SquatCounter();
    expect(run(counter, rep(HIGH_KNEE))).toBe(0);
    expect(counter.lastRejection).toBe("one_leg");
  });
  it("두 발을 앞뒤로 벌린 런지는 세지 않는다", () => {
    expect(squatFrameEvidence(landmarks(LUNGE)).split).toBeGreaterThan(SQUAT_FILTER.max_split);
    const counter = new SquatCounter();
    expect(run(counter, rep(LUNGE))).toBe(0);
    expect(counter.lastRejection).toBe("split_stance");
  });
  it("손으로 바닥을 짚으면 세지 않는다", () => {
    const counter = new SquatCounter();
    expect(run(counter, rep(FLOOR_TOUCH))).toBe(0);
    expect(counter.lastRejection).toBe("hands_down");
  });
  it("상체가 엎드린 자세는 세지 않는다", () => {
    expect(squatFrameEvidence(landmarks(PRONE)).lean).toBeGreaterThan(SQUAT_FILTER.max_torso_lean);
    const counter = new SquatCounter();
    expect(run(counter, rep(PRONE))).toBe(0);
    expect(counter.lastRejection).toBe("torso");
  });
  it("상체 관절이 보이지 않으면 상체·손 조건은 건너뛴다(현재 한계)", () => {
    expect(run(new SquatCounter(), rep(legsOnly(FLOOR_TOUCH)))).toBe(1);
  });
  it("무릎을 편 채 한 다른 동작은 다음 왕복의 판정에 섞이지 않는다", () => {
    const counter = new SquatCounter();
    expect(run(counter, [STAND, STAND, STAND, FOLD, FOLD, FOLD, STAND, STAND, STAND, SQUAT, SQUAT, SQUAT, STAND, STAND, STAND])).toBe(1);
  });
  it("거른 왕복 다음의 정상 왕복은 센다", () => {
    const counter = new SquatCounter();
    expect(run(counter, [...rep(LUNGE), ...rep(SQUAT)])).toBe(1);
  });
});

type Point = [number, number, number, number, 0 | 1];
type Meta = { id: string; exercise: string };
const root = new URL("../../datasets/pose/", import.meta.url);
const exercises = new Map((["mendeley", "demo"] as const).flatMap((name) => (JSON.parse(readFileSync(new URL(`${name}-clips.json`, root), "utf8")).clips as Meta[]).map((c) => [c.id, c.exercise] as const)));
const others = (["mendeley", "demo"] as const).flatMap((name) => (JSON.parse(gunzipSync(readFileSync(new URL(`${name}-landmarks.json.gz`, root))).toString("utf8")) as { clips: { id: string; frames: [number, Point[]][] }[] }).clips)
  .filter(({ id }) => exercises.get(id) !== "squat");

// 거름 조건의 후보값을 이 데이터를 보고 골랐다. 일반화 근거가 아니라 값을 바꿀 때 되돌아가는지 보는 회귀 검사다.
describe("기존 측면·시범 좌표의 다른 운동 회귀 (정면 검증이 아니다)", () => {
  it.each(others.map(({ id, frames }) => ({ id, frames })))("$id: 스쿼트를 세지 않는다", ({ frames }) => {
    const counter = new SquatCounter();
    let counted = 0;
    for (const [time, points] of frames) {
      const l: Landmark[] = [];
      points.forEach(([x, y, z, visibility, inFrame], i) => { l[11 + i] = { x, y, z, visibility, in_frame: inFrame === 1 }; });
      if (counter.update(l, time).completed) counted++;
    }
    expect(counted).toBe(0);
  });
});
