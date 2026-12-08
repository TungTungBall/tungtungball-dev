import { describe, expect, it } from "vitest";
import { RUNE_STROKES, recognizeRune, type RuneId, type Stroke } from "@/lib/healthmith/rune-recognizer";

/** 문양을 화면 크기로 키우고, 획 순서·방향을 바꾸고, 약간 흔든다. */
function drawn(id: RuneId, { scale = 3, reverse = false, shake = 0, seed = 1 } = {}): Stroke[] {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  const strokes = RUNE_STROKES[id].map((stroke) => {
    const points: Stroke = [];
    for (let i = 0; i < stroke.length - 1; i++) {
      const [x1, y1] = stroke[i], [x2, y2] = stroke[i + 1];
      for (let t = 0; t < 8; t++) points.push([(x1 + (x2 - x1) * t / 8) * scale + rand() * shake, (y1 + (y2 - y1) * t / 8) * scale + rand() * shake]);
    }
    points.push([stroke[stroke.length - 1][0] * scale, stroke[stroke.length - 1][1] * scale]);
    return reverse ? points.reverse() : points;
  });
  return reverse ? strokes.reverse() : strokes;
}

describe("rune recognizer", () => {
  it.each(Object.keys(RUNE_STROKES) as RuneId[])("recognizes %s drawn larger, reversed and slightly shaken", (id) => {
    const result = recognizeRune(drawn(id, { reverse: true, shake: 6 }));
    expect(result.rune).toBe(id);
    expect(result.quality).not.toBeNull();
  });

  it("rates a clean drawing as perfect", () => {
    expect(recognizeRune(drawn("kenaz")).quality).toBe("perfect");
  });

  it("returns no rune for a dot or an empty drawing", () => {
    expect(recognizeRune([[[10, 10], [10, 10]]]).rune).toBeNull();
    expect(recognizeRune([]).rune).toBeNull();
  });

  it("returns no rune for a scribble far from every template", () => {
    const spiral: Stroke = Array.from({ length: 60 }, (_, i) => [Math.cos(i / 3) * i * 2, Math.sin(i / 3) * i * 2]);
    expect(recognizeRune([spiral, [[0, 0], [120, 5], [3, 118], [117, 121]]]).rune).toBeNull();
  });
});
