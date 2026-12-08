/**
 * 룬 그림 인식(선 방향을 포함한 점 구름). 서버의 private.raid_cloud/raid_match와 같은 방식·같은 문양을 쓴다.
 * - 점마다 위치와 선 방향을 비교하고, 그림↔문양 양쪽 중 나쁜 쪽을 거리로 삼아 빠지거나 남는 획을 감점한다.
 * - 약간의 기울기와 가로 비율 차이는 여러 변형을 만들어 가장 가까운 것을 쓴다. 획 순서·방향은 보지 않는다.
 * 화면은 이 결과로 어떤 룬인지 고르고, 실제 성공·실패와 보석 차감은 서버가 다시 판정한다.
 * 문양이나 아래 수치를 바꿀 때는 supabase 마이그레이션의 private.raid_catalog()·raid_match()와 함께 바꾼다.
 */
export type RuneId = "kenaz" | "laguz" | "isa" | "thurisaz" | "sowilo" | "tiwaz" | "hagalaz" | "uruz" | "algiz" | "berkano";
export type Stroke = [number, number][];

export const RUNE_STROKES: Record<RuneId, Stroke[]> = {
  kenaz: [[[70, 5], [25, 50], [70, 95]]],
  laguz: [[[35, 0], [35, 100]], [[35, 0], [70, 35]]],
  isa: [[[50, 0], [50, 100]]],
  thurisaz: [[[30, 0], [30, 100]], [[30, 22], [72, 50], [30, 78]]],
  sowilo: [[[68, 0], [32, 38], [68, 62], [32, 100]]],
  tiwaz: [[[50, 0], [50, 100]], [[12, 40], [50, 0], [88, 40]]],
  hagalaz: [[[25, 0], [25, 100]], [[75, 0], [75, 100]], [[25, 30], [75, 70]]],
  uruz: [[[25, 100], [25, 0], [75, 35], [75, 100]]],
  algiz: [[[50, 0], [50, 100]], [[50, 50], [12, 8]], [[50, 50], [88, 8]]],
  berkano: [[[30, 0], [30, 100]], [[30, 0], [70, 25], [30, 50], [70, 75], [30, 100]]],
};

/** 거리 한도 3개는 서버 카탈로그의 max_distance·perfect_distance·good_distance와 같다. 나머지는 raid_match의 상수와 같다. */
export const RECOGNITION = {
  samples: 48, maxDistance: 1.9, perfectDistance: 0.85, goodDistance: 1.35,
  angleWeight: 0.4, tailRatio: 0.15, scale: 9.5, rotations: [-10, 0, 10], stretches: [0.8, 1, 1.25],
} as const;

/** x·y는 위치, a는 그 점에서의 선 방향(라디안). */
export type CloudPoint = { x: number; y: number; a: number };

/** 획 목록을 길이를 따라 고르게 찍은 약 48점으로 바꾼다. 길이가 0이면 null. */
export function toCloud(strokes: Stroke[]): CloudPoint[] | null {
  const lengths = strokes.map((s) => {
    const cum = [0];
    for (let i = 1; i < s.length; i++) cum.push(cum[i - 1] + Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]));
    return cum;
  });
  const total = lengths.reduce((sum, cum, i) => sum + (strokes[i].length ? cum[cum.length - 1] : 0), 0);
  if (!(total > 0)) return null;
  const step = total / RECOGNITION.samples, window = total / 32;
  const out: CloudPoint[] = [];
  strokes.forEach((s, index) => {
    const cum = lengths[index], len = cum[cum.length - 1];
    if (s.length < 2 || len <= 0) return;
    const at = (d: number): [number, number] => {
      const c = Math.max(0, Math.min(len, d));
      let i = 1;
      while (i < s.length - 1 && cum[i] < c) i++;
      const l = cum[i] - cum[i - 1], t = l > 0 ? (c - cum[i - 1]) / l : 0;
      return [s[i - 1][0] + (s[i][0] - s[i - 1][0]) * t, s[i - 1][1] + (s[i][1] - s[i - 1][1]) * t];
    };
    const m = Math.max(2, Math.floor(len / step + 0.5));
    for (let k = 0; k < m; k++) {
      const d = ((k + 0.5) * len) / m, p = at(d), before = at(d - window), after = at(d + window);
      out.push({ x: p[0], y: p[1], a: Math.atan2(after[1] - before[1], after[0] - before[0]) });
    }
  });
  return out;
}

/** 기울이고(rotation) 가로로 늘린(stretch) 뒤 큰 변의 길이를 1, 무게중심을 원점으로 맞춘다. */
function normalize(points: CloudPoint[], rotation: number, stretch: number): CloudPoint[] {
  const c = Math.cos((rotation * Math.PI) / 180), s = Math.sin((rotation * Math.PI) / 180);
  const moved = points.map((p) => {
    const dx = Math.cos(p.a), dy = Math.sin(p.a);
    return { x: (p.x * c - p.y * s) * stretch, y: p.x * s + p.y * c, a: Math.atan2(dx * s + dy * c, (dx * c - dy * s) * stretch) };
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, mx = 0, my = 0;
  for (const p of moved) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); mx += p.x; my += p.y; }
  const size = Math.max(maxX - minX, maxY - minY) || 1;
  mx /= moved.length; my /= moved.length;
  return moved.map((p) => ({ x: (p.x - mx) / size, y: (p.y - my) / size, a: p.a }));
}

/** from의 각 점에서 to의 가장 가까운 점까지 거리. 평균과 가장 먼 15% 평균을 반씩 섞는다. */
function oneWay(from: CloudPoint[], to: CloudPoint[]): number {
  const distances = from.map((p) => {
    let min = Infinity;
    for (const q of to) {
      let angle = Math.abs(p.a - q.a) % Math.PI;
      if (angle > Math.PI / 2) angle = Math.PI - angle; // 그은 방향은 무시한다
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (RECOGNITION.angleWeight * angle) ** 2;
      if (d < min) min = d;
    }
    return Math.sqrt(min);
  }).sort((a, b) => b - a);
  const tail = Math.ceil(distances.length * RECOGNITION.tailRatio);
  const mean = distances.reduce((s, d) => s + d, 0) / distances.length;
  return (mean + distances.slice(0, tail).reduce((s, d) => s + d, 0) / tail) / 2;
}

const variants = (cloud: CloudPoint[]) => RECOGNITION.rotations.flatMap((r) => RECOGNITION.stretches.map((s) => normalize(cloud, r, s)));

function matchVariants(drawn: CloudPoint[][], template: CloudPoint[]): number {
  let best = Infinity;
  for (const v of drawn) best = Math.min(best, Math.max(oneWay(v, template), oneWay(template, v)));
  return best * RECOGNITION.scale;
}

/** 그림 점 구름(drawn)과 문양 점 구름(template)의 거리. 둘 다 toCloud 결과다. */
export function cloudMatch(drawn: CloudPoint[], template: CloudPoint[]): number {
  return matchVariants(variants(drawn), normalize(template, 0, 1));
}

const TEMPLATES = (Object.keys(RUNE_STROKES) as RuneId[]).map((id) => ({ id, cloud: normalize(toCloud(RUNE_STROKES[id])!, 0, 1) }));

export type Recognition = { rune: RuneId | null; distance: number | null; quality: "perfect" | "good" | "faint" | null };

/** 가장 가까운 룬을 고른다. 거리 한도를 넘으면 rune은 null(실패)이다. */
export function recognizeRune(strokes: Stroke[]): Recognition {
  const cloud = toCloud(strokes);
  if (!cloud) return { rune: null, distance: null, quality: null };
  const drawn = variants(cloud);
  let best: RuneId | null = null, distance = Infinity;
  for (const t of TEMPLATES) { const d = matchVariants(drawn, t.cloud); if (d < distance) { distance = d; best = t.id; } }
  if (distance > RECOGNITION.maxDistance) return { rune: null, distance, quality: null };
  const quality = distance < RECOGNITION.perfectDistance ? "perfect" : distance < RECOGNITION.goodDistance ? "good" : "faint";
  return { rune: best, distance, quality };
}

/**
 * 손을 뗀 뒤 시전까지 기다릴 시간(ms). 획 수까지 맞게 완성한 룬은 바로 시전해 보호막·치유를 제때 쓰게 한다.
 * 라구즈(세로 획+빗금)는 꺾인 룬을 끊어 그릴 때의 앞부분과 같아 조금 더 기다리고,
 * 세로 한 획(이사, 다른 룬 6개의 첫 획)과 덜 맞는 그림은 다음 획을 기다린다.
 */
export const CAST_DELAY = { fast: 200, laguz: 600, open: 900 } as const;
export function castDelay(strokes: Stroke[]): number {
  const { rune, quality } = recognizeRune(strokes);
  if (!rune || rune === "isa" || quality === "faint" || RUNE_STROKES[rune].length !== strokes.length) return CAST_DELAY.open;
  return rune === "laguz" ? CAST_DELAY.laguz : CAST_DELAY.fast;
}
