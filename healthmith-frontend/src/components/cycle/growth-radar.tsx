import type { Profile } from "./contract";

/** 서버 계산(growth-2)의 축 순서와 이름. 응답이 없을 때도 같은 틀을 그린다. */
export const GROWTH_AXES = ["근력", "지구력", "회복력", "꾸준함", "활동량", "강도"] as const;
const CENTER_X = 160, CENTER_Y = 150, RADIUS = 104, LABEL_RADIUS = 126;

function point(index: number, ratio: number): [number, number] {
  const angle = (index * 60 - 90) * Math.PI / 180;
  return [CENTER_X + Math.cos(angle) * RADIUS * ratio, CENTER_Y + Math.sin(angle) * RADIUS * ratio];
}
const polygon = (values: number[]) => values.map((value, index) => point(index, value).map(n => n.toFixed(1)).join(",")).join(" ");

export type RadarState = "loading" | "collecting" | "ready" | "unavailable";

/**
 * 프로필 중앙의 성장 육각형.
 * - 기록이 3회 미만이거나 불러오지 못해도 틀과 축 이름은 항상 보여 준다.
 * - 서버는 모든 축을 최저 5점으로 보낸다(계산 자료가 없는 축 포함).
 * - 값이 없는 축(null)이 오면 "자료 없음"으로 표시하고 다각형은 해당 축을 중심에 둔다.
 */
export function GrowthRadar({ profile, state }: { profile: Profile | null; state: RadarState }) {
  const axes = GROWTH_AXES.map(name => profile?.axes.find(axis => axis.name === name) ?? { name, value: null, status: "insufficient" });
  const known = axes.filter(axis => axis.value !== null).length;
  const showValues = state === "ready" && known > 0;
  const description = state === "ready"
    ? `나의 성장 육각형. ${axes.map(axis => `${axis.name} ${axis.value === null ? "자료 없음" : `${axis.value}점`}`).join(", ")}`
    : state === "collecting" ? `나의 성장 육각형. 기록을 모으는 중이에요. ${profile?.sample_count ?? 0} / 3회` : "나의 성장 육각형";

  return <svg viewBox="0 0 320 310" role="img" aria-label={description} className="hm-growth-radar">
    {[0.25, 0.5, 0.75, 1].map(ratio => <polygon key={ratio} points={polygon(Array(6).fill(ratio))} className={ratio === 1 ? "is-outer" : "is-grid"} />)}
    {axes.map((axis, index) => { const [x, y] = point(index, 1); return <line key={axis.name} x1={CENTER_X} y1={CENTER_Y} x2={x} y2={y} className="is-spoke" />; })}
    {showValues && <polygon points={polygon(axes.map(axis => (axis.value ?? 0) / 100))} className="is-value" />}
    {showValues && axes.map((axis, index) => { if (axis.value === null) return null; const [x, y] = point(index, axis.value / 100); return <circle key={axis.name} cx={x} cy={y} r="4" className="is-dot" />; })}
    {axes.map((axis, index) => {
      const angle = (index * 60 - 90) * Math.PI / 180;
      const x = CENTER_X + Math.cos(angle) * LABEL_RADIUS, y = CENTER_Y + Math.sin(angle) * LABEL_RADIUS;
      const anchor = Math.abs(Math.cos(angle)) < 0.2 ? "middle" : Math.cos(angle) > 0 ? "start" : "end";
      const offset = index === 0 ? -10 : index === 3 ? 8 : 0;
      const missing = showValues && axis.value === null;
      return <text key={axis.name} x={x} y={y + offset} textAnchor={anchor} className={missing ? "is-label is-missing" : "is-label"}>
        <tspan x={x} dy="0">{axis.name}</tspan>
        {showValues && <tspan x={x} dy="17" className="is-score">{axis.value === null ? "자료 없음" : axis.value}</tspan>}
      </text>;
    })}
    {state === "collecting" && <g className="is-overlay">
      <rect x={CENTER_X - 62} y={CENTER_Y - 30} width="124" height="60" rx="8" />
      <text x={CENTER_X} y={CENTER_Y - 6} textAnchor="middle" className="is-overlay-title">기록 모으는 중</text>
      <text x={CENTER_X} y={CENTER_Y + 17} textAnchor="middle" className="is-overlay-count">{profile?.sample_count ?? 0} / 3회</text>
    </g>}
  </svg>;
}
