import {it,expect} from 'vitest';
import {ruleFor,CAMERA_RULES} from '@/components/cycle/camera-rules';
import type {Plan} from '@/components/cycle/contract';
it('계획에 저장한 판정기를 그대로 고르고 모르는 ID는 차단한다',()=>{
 for(const id of Object.keys(CAMERA_RULES))expect(ruleFor({counter:id} as Plan)).toBe(CAMERA_RULES[id as keyof typeof CAMERA_RULES]);
 for(const id of ['unknown','toString','__proto__'])expect(ruleFor({counter:id} as Plan).method).toBe('unsupported');
 expect(ruleFor({family:'squat'} as Plan).method).toBe('unsupported');
 expect(ruleFor({family:'push_up'} as Plan).method).toBe('frontal-pushup');
});
