import { jointAngle, RepetitionCounter, type Landmark, type PoseRule } from "./pose-counter";

export const SQUAT_COUNTER_VERSION = "squat-knee-hip-2-candidate";
/** 기존 시연 규칙(datasets/pose/demo-rules.json squat)과 같은 무릎 각도 기준. */
export const SQUAT_KNEE_RULE: PoseRule = { joints: [23, 25, 27], contracted_angle: 95, extended_angle: 155, min_visibility: 0.5, stable_frames: 2, min_cycle_ms: 450, max_gap_ms: 300, movement_degrees: 3 };
/** 한 왕복 동안 엉덩이 높이 비율이 이 값 이하로 내려가야 1회로 인정한다. 정면 실측 전 후보값이다. */
export const SQUAT_HIP_DEPTH = 0.8;
/**
 * 스쿼트가 아닌 동작을 거르는 조건. 기존 측면·사선·시범 좌표(datasets/pose)를 재생해 고른 후보값이며 정면 실측 전이다.
 * 각 조건은 필요한 관절이 보인 프레임에서만 확인한다. 관절이 보이지 않으면 그 조건은 건너뛴다.
 */
export const SQUAT_FILTER = {
  /** 두 다리가 보이면, 같은 순간 두 무릎이 모두 이 각도 이하로 굽혀져야 한다. 한쪽 무릎만 드는 동작을 거른다. */
  both_knees_angle: 120,
  /** 오른다리가 보인 프레임이 왕복의 이 비율 이상일 때만 두 무릎 조건을 적용한다. 측면에서 반대쪽 다리가 가려지는 경우를 피한다. */
  both_knees_min_share: 0.5,
  /** 두 발목의 앞뒤 간격(엉덩이 축에 수직인 수평 성분) ÷ 다리 길이. 넘으면 런지처럼 다리를 앞뒤로 벌린 자세로 본다. */
  max_split: 0.7,
  /** 상체(엉덩이 가운데 → 어깨 가운데)가 수직에서 기운 각도. 넘으면 버피·기어가기처럼 몸이 눕거나 엎드린 자세로 본다. */
  max_torso_lean: 80,
  /** (더 낮은 발목 높이 − 손목 높이) ÷ 다리 길이. 0보다 작으면 손이 발목보다 낮아 바닥을 짚은 것으로 본다. */
  min_wrist_height: 0,
  /** 무릎을 편 자세가 이 프레임 수만큼 이어지면 다음 왕복의 근거를 새로 모은다. 왕복 사이의 다른 동작이 다음 왕복에 섞이지 않게 한다. */
  idle_frames: 3,
} as const;

export type SquatRejection = "shallow" | "one_leg" | "split_stance" | "torso" | "hands_down";

const LEGS: [number, number, number][] = [[23, 25, 27], [24, 26, 28]];
const visible = (p: Landmark | undefined): p is Landmark => !!p && p.in_frame && p.visibility >= SQUAT_KNEE_RULE.min_visibility && [p.x, p.y, p.z].every(Number.isFinite);

function legLength(points: Landmark[], [h, k, a]: [number, number, number]): number | null {
  const [hip, knee, ankle] = [points[h], points[k], points[a]];
  if (!visible(hip) || !visible(knee) || !visible(ankle)) return null;
  const length = Math.hypot(hip.x - knee.x, hip.y - knee.y, hip.z - knee.z) + Math.hypot(knee.x - ankle.x, knee.y - ankle.y, knee.z - ankle.z);
  return length > 1e-6 ? length : null;
}

/** (발목 y − 엉덩이 y) / 다리 3D 길이. 보이는 다리만 쓰고, 둘 다 보이면 평균. 월드 좌표의 y는 아래가 +다. */
export function hipHeightRatio(points: Landmark[]): number | null {
  const values: number[] = [];
  for (const ids of LEGS) {
    const length = legLength(points, ids);
    if (length !== null) values.push((points[ids[2]].y - points[ids[0]].y) / length);
  }
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

type Point3 = { x: number; y: number; z: number };
function middle(points: Landmark[], a: number, b: number): Point3 | null {
  const p = points[a], q = points[b];
  if (visible(p) && visible(q)) return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
  return visible(p) ? p : visible(q) ? q : null;
}

/** 한 프레임에서 거름 조건에 쓰는 값. 필요한 관절이 보이지 않으면 null이다. */
export function squatFrameEvidence(points: Landmark[]) {
  const angle = ([h, k, a]: [number, number, number]) => visible(points[h]) && visible(points[k]) && visible(points[a]) ? jointAngle(points[h], points[k], points[a]) : null;
  const left = angle(LEGS[0]), right = angle(LEGS[1]);
  const lengths = LEGS.map((ids) => legLength(points, ids)).filter((n): n is number => n !== null);
  const length = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : null;
  let split: number | null = null;
  if (length !== null && [23, 24, 27, 28].every((i) => visible(points[i]))) {
    const hx = points[24].x - points[23].x, hz = points[24].z - points[23].z, hipWidth = Math.hypot(hx, hz);
    const ax = points[28].x - points[27].x, az = points[28].z - points[27].z;
    if (hipWidth > 1e-6) split = Math.abs(ax * hz - az * hx) / hipWidth / length;
  }
  let lean: number | null = null;
  const shoulder = middle(points, 11, 12), hip = middle(points, 23, 24);
  if (shoulder && hip) {
    const dx = shoulder.x - hip.x, dy = shoulder.y - hip.y, dz = shoulder.z - hip.z, size = Math.hypot(dx, dy, dz);
    if (size > 1e-6) lean = Math.acos(Math.max(-1, Math.min(1, -dy / size))) * 180 / Math.PI;
  }
  let wrist: number | null = null;
  const ankles = [points[27], points[28]].filter(visible);
  if (length !== null && ankles.length) {
    const floor = Math.max(...ankles.map((p) => p.y));
    for (const p of [points[15], points[16]]) if (visible(p)) wrist = Math.min(wrist ?? Infinity, (floor - p.y) / length);
  }
  return { left, right, split, lean, wrist };
}

type Window = { frames: number; rightFrames: number; bothKnees: number | null; split: number | null; lean: number | null; wrist: number | null };
const emptyWindow = (): Window => ({ frames: 0, rightFrames: 0, bothKnees: null, split: null, lean: null, wrist: null });
const lower = (a: number | null, b: number | null) => a === null ? b : b === null ? a : Math.min(a, b);
const higher = (a: number | null, b: number | null) => a === null ? b : b === null ? a : Math.max(a, b);

/** 한 왕복 동안 모은 값으로 거를 이유를 고른다. 거를 이유가 없으면 null. */
export function squatRejection(w: Window): Exclude<SquatRejection, "shallow"> | null {
  if (w.wrist !== null && w.wrist < SQUAT_FILTER.min_wrist_height) return "hands_down";
  if (w.lean !== null && w.lean > SQUAT_FILTER.max_torso_lean) return "torso";
  if (w.split !== null && w.split > SQUAT_FILTER.max_split) return "split_stance";
  if (w.frames > 0 && w.rightFrames / w.frames >= SQUAT_FILTER.both_knees_min_share && (w.bothKnees === null || w.bothKnees > SQUAT_FILTER.both_knees_angle)) return "one_leg";
  return null;
}

/**
 * 무릎 각도 왕복(RepetitionCounter)을 기본으로 세고, 그 왕복 동안 엉덩이가 충분히 내려갔을 때만 인정한다.
 * 그다음 SQUAT_FILTER로 스쿼트가 아닌 동작을 거른다. 두 판정기의 횟수를 더하지 않는다. 하나의 판정기 안에서 신호를 모두 요구한다.
 */
export class SquatCounter {
  private readonly knee = new RepetitionCounter(SQUAT_KNEE_RULE);
  private lowest = Infinity;
  private window = emptyWindow();
  private standing = 0;
  /** 마지막 왕복을 세지 않은 이유. 센 왕복이면 null. */
  lastRejection: SquatRejection | null = null;
  reset() { this.knee.reset(); this.clear(); }
  suspend() { this.knee.suspend(); this.clear(); }
  private clear() { this.lowest = Infinity; this.window = emptyWindow(); this.standing = 0; }
  update(points: Landmark[], time: number): { completed: boolean; tracking: boolean; moving: boolean } {
    const result = this.knee.update(points, time);
    // 추적이 끊긴 구간의 값은 다음 왕복의 근거로 쓰지 않는다.
    if (!result.tracking) { this.clear(); return result; }
    const ratio = hipHeightRatio(points);
    if (ratio !== null) this.lowest = Math.min(this.lowest, ratio);
    const e = squatFrameEvidence(points);
    this.standing = e.left !== null && e.left >= SQUAT_KNEE_RULE.extended_angle ? this.standing + 1 : 0;
    if (this.standing >= SQUAT_FILTER.idle_frames && !result.completed) this.window = emptyWindow();
    const w = this.window;
    w.frames += 1;
    if (e.right !== null) w.rightFrames += 1;
    if (e.left !== null && e.right !== null) w.bothKnees = lower(w.bothKnees, Math.max(e.left, e.right));
    w.split = higher(w.split, e.split); w.lean = higher(w.lean, e.lean); w.wrist = lower(w.wrist, e.wrist);
    if (!result.completed) return result;
    this.lastRejection = this.lowest <= SQUAT_HIP_DEPTH ? squatRejection(w) : "shallow";
    this.lowest = ratio ?? Infinity;
    this.window = emptyWindow(); this.standing = 0;
    return { ...result, completed: this.lastRejection === null };
  }
}
