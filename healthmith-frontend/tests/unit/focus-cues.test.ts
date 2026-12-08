import { describe, expect, it } from "vitest";
import { focusCueFor } from "@/lib/healthmith/focus-cues";

describe("focusCueFor", () => {
  it.each(["push_up_knee", "push_up_standard", "squat_bodyweight"])("%s에 내려갈 때와 올라올 때 안내가 있다", id => {
    const cue = focusCueFor(id);
    expect(cue?.down).toBeTruthy();
    expect(cue?.up).toBeTruthy();
  });

  it("모르는 운동에는 안내를 지어내지 않는다", () => {
    expect(focusCueFor("unknown")).toBeNull();
  });
});
