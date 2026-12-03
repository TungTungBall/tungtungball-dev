import { describe, expect, it } from "vitest";
import { hasPerson, PRESENCE_MIN_POINTS } from "@/lib/healthmith/presence";

const point = (visibility: number, in_frame = true) => ({ x: 0.5, y: 0.5, z: 0, visibility, in_frame });

describe("hasPerson", () => {
  it("랜드마크가 없으면 사람이 없다", () => expect(hasPerson([])).toBe(false));
  it("자세와 상관없이 충분한 관절이 보이면 사람이 있다", () => expect(hasPerson(Array.from({ length: 33 }, () => point(0.9)))).toBe(true));
  it("보이는 관절이 기준보다 적으면 사람이 없다", () => {
    const pts = Array.from({ length: 33 }, (_, i) => point(i < PRESENCE_MIN_POINTS - 1 ? 0.9 : 0.1));
    expect(hasPerson(pts)).toBe(false);
  });
  it("화면 밖 관절은 세지 않는다", () => expect(hasPerson(Array.from({ length: 33 }, () => point(0.9, false)))).toBe(false));
});
