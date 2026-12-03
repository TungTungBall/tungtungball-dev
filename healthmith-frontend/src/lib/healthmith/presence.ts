import type { Landmark } from "./pose-counter";

/** 준비 화면은 자세가 아니라 카메라 앞에 사람이 있는지만 본다. */
export const PRESENCE_MIN_POINTS = 8;
export const PRESENCE_MIN_VISIBILITY = 0.5;
/** 이 시간 동안 계속 보이면 인식 완료로 고정한다. 한두 프레임의 오검출로 넘어가지 않게 한다. */
export const PRESENCE_HOLD_MS = 500;

export function hasPerson(points: readonly Landmark[]): boolean {
  let visible = 0;
  for (const p of points) {
    if (p.in_frame && Number.isFinite(p.visibility) && p.visibility >= PRESENCE_MIN_VISIBILITY) visible += 1;
  }
  return visible >= PRESENCE_MIN_POINTS;
}

/** MediaPipe Pose 33점 중 막대 사람을 그릴 연결선. 얼굴 세부 점은 빼고 몸통·팔·다리만 잇는다. */
export const SKELETON_CONNECTIONS: readonly (readonly [number, number])[] = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32],
];

/** 화면 좌표(0~1) 랜드마크를 캔버스에 막대 사람으로 그린다. 보이지 않는 점은 그리지 않는다. */
export function drawSkeleton(ctx: CanvasRenderingContext2D, points: readonly Landmark[], color: string): void {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  const seen = (i: number) => { const p = points[i]; return p && p.visibility >= PRESENCE_MIN_VISIBILITY ? p : null; };
  const line = Math.max(3, width / 120);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = line; ctx.lineCap = "round";
  for (const [a, b] of SKELETON_CONNECTIONS) {
    const p = seen(a), q = seen(b);
    if (!p || !q) continue;
    ctx.beginPath(); ctx.moveTo(p.x * width, p.y * height); ctx.lineTo(q.x * width, q.y * height); ctx.stroke();
  }
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const p = seen(i);
    if (p) { ctx.beginPath(); ctx.arc(p.x * width, p.y * height, line, 0, Math.PI * 2); ctx.fill(); }
  }
  // 머리는 코를 중심으로 어깨 폭에 맞춘 원으로 그린다.
  const nose = seen(0), l = seen(11), r = seen(12);
  if (nose) {
    const radius = l && r ? Math.hypot((l.x - r.x) * width, (l.y - r.y) * height) * 0.35 : line * 4;
    ctx.beginPath(); ctx.arc(nose.x * width, nose.y * height, radius, 0, Math.PI * 2); ctx.stroke();
  }
}
