import type {Plan} from "./contract";

export const CAMERA_RULES = {
  "frontal-pushup": {method:"frontal-pushup"}, "squat-knee-hip": {method:"squat-knee-hip"},
  "frontal-side-bend": {method:"frontal-side-bend"}, "frontal-arm-raise": {method:"frontal-arm-raise"},
  "frontal-chest-fly": {method:"frontal-chest-fly"}, "frontal-neck-tilt": {method:"frontal-neck-tilt"},
  unsupported: {method:"unsupported"},
} as const;
// 이전 푸시업 계획만 판정기 생략을 허용한다. 모르는 ID를 푸시업으로 세지 않는다.
export const ruleFor=(plan?:Plan)=>plan?.counter ? (Object.hasOwn(CAMERA_RULES,plan.counter) ? CAMERA_RULES[plan.counter as keyof typeof CAMERA_RULES] : CAMERA_RULES.unsupported) : (!plan?.family || plan.family==="push_up") ? CAMERA_RULES["frontal-pushup"] : CAMERA_RULES.unsupported;
export const cameraGuide=(plan?:Plan)=>plan?.instructions?.start ?? "카메라를 정면에 고정하고 몸이 화면에 들어오게 맞춰 주세요.";
