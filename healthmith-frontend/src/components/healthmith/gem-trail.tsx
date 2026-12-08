import { Gem } from "./gem";

const STAGES = [["mined", "채굴"], ["split", "쪼개기"], ["washed", "세척"], ["cut", "가공"], ["polished", "연마"]] as const;

/**
 * 다섯 단계를 보석이 다듬어지는 순서로 보여 준다.
 * counts가 없으면 과정 소개로 모두 선명하게, 있으면 목표를 채운 단계와 진행 중인 단계만 선명하게 그린다.
 */
export function GemTrail({ counts, reps = 0, current, showCounts = false }: { counts?: number[]; reps?: number; current?: number; showCounts?: boolean }) {
  return <ol className="hm-gem-trail" aria-label="보석을 다듬는 다섯 단계">
    {STAGES.map(([state, name], index) => {
      const done = counts !== undefined && counts[index] >= reps;
      const now = current === index + 1;
      return <li key={state} className={!counts || done ? "is-done" : now ? "is-now" : "is-waiting"} aria-current={now ? "step" : undefined}>
        <Gem state={state} />
        <span>{name}</span>
        {showCounts && counts && <strong>{counts[index]}회</strong>}
        {counts && <span className="sr-only">{done ? "완료" : now ? "진행 중" : "미완료"}</span>}
      </li>;
    })}
  </ol>;
}
