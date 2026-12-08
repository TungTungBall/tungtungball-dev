"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { Gem } from "@/components/healthmith/gem";
import { RUNE_STROKES, type RuneId, type Stroke } from "@/lib/healthmith/rune-recognizer";
import { raidCall } from "./actions";
import type { Battle, BattleReply, CastResult, Element, RaidState, Rules } from "./contract";
import { createRaidEngine, ELEMENTS, runeColor, type HudState } from "./engine";

const END_TEXT: Record<string, string> = {
  defeated: "적을 쓰러뜨렸어요.", out_of_gems: "보석을 모두 써서 전투가 끝났어요.", fallen: "체력이 다해 물러났어요.",
  retreat: "전투에서 물러났어요.", expired: "오래 비워 둔 전투가 끝났어요.",
};

function Glyph({ id, color, width = 10 }: { id: RuneId; color: string; width?: number }) {
  return <svg viewBox="-12 -12 124 124" aria-hidden="true">{RUNE_STROKES[id].map((st, i) =>
    <polyline key={i} points={st.map((p) => p.join(",")).join(" ")} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />)}</svg>;
}
function Chip({ element }: { element: Element }) {
  return <span className="rd-chip" style={{ "--c": ELEMENTS[element].color } as CSSProperties}>{ELEMENTS[element].name}</span>;
}
const weakOf = (rules: Rules, el: Element) => (Object.entries(rules.affinity[el] ?? {}) as [Element, number][]).filter(([, v]) => v > 1).map(([k]) => k);
const resistOf = (rules: Rules, el: Element) => (Object.entries(rules.affinity[el] ?? {}) as [Element, number][]).filter(([, v]) => v < 1).map(([k]) => k);

export function RaidGame() {
  const [phase, setPhase] = useState<"loading" | "signed-out" | "lobby" | "battle" | "result">("loading");
  const [state, setState] = useState<RaidState | null>(null);
  const [battle, setBattle] = useState<Battle | null>(null);
  const [gems, setGems] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const applyState = useCallback((r: Awaited<ReturnType<typeof raidCall>>) => {
    if (!r.ok) { if (r.code === "UNAUTHORIZED") setPhase("signed-out"); else { setMessage(r.message); setPhase("lobby"); } return; }
    const s = r.data as RaidState; setState(s); setGems(s.gems_available);
    if (s.active_battle) { setBattle(s.active_battle); setPhase("battle"); } else setPhase((p) => p === "result" ? p : "lobby");
  }, []);
  const refresh = useCallback(async () => applyState(await raidCall("state")), [applyState]);
  useEffect(() => { let alive = true; raidCall("state").then((r) => { if (alive) applyState(r); }); return () => { alive = false; }; }, [applyState]);

  async function start() {
    if (busy) return; setBusy(true); setMessage(null);
    const r = await raidCall("start", null, {}, crypto.randomUUID());
    setBusy(false);
    if (!r.ok) { setMessage(r.message); if (r.code === "ACTIVE_BATTLE" || r.code === "NO_GEMS") await refresh(); return; }
    const reply = r.data as BattleReply; setBattle(reply.battle); setGems(reply.gems_available); setPhase("battle");
  }
  const finished = useCallback((b: Battle) => { setBattle(b); setPhase("result"); void raidCall("state").then((r) => { if (r.ok) { const s = r.data as RaidState; setState(s); setGems(s.gems_available); } }); }, []);

  if (phase === "loading") return <section className="rd-wrap"><div className="hm-skeleton" role="status"><span className="sr-only">토벌 정보를 불러오고 있어요.</span><span /><span /><span /></div></section>;
  if (phase === "signed-out") return <section className="rd-wrap rd-lobby"><h1>보석 토벌</h1><p className="hm-description">로그인하면 운동으로 모은 보석으로 토벌에 나갈 수 있어요.</p><Link className="hm-action" href="/login?next=/raid">로그인하기</Link></section>;
  if (phase === "battle" && battle && state) return <BattleScreen key={battle.id} battle={battle} rules={state.rules} gems={gems} onGems={setGems} onEnd={finished} />;

  const rules = state?.rules, next = state?.next_encounter;
  if (phase === "result" && battle && rules) {
    const won = battle.status === "won";
    return <section className="rd-wrap rd-result">
      <p className="hm-eyebrow">{battle.stage}번째 토벌 · {battle.encounter.name}</p>
      <h1>{won ? "토벌 성공" : "토벌 종료"}</h1>
      <p className="hm-description">{END_TEXT[battle.end_reason ?? "retreat"]}</p>
      <div className="rd-stats">
        <div><b>{battle.gems_cast + battle.gems_broken}</b>쓴 보석</div>
        <div><b>{battle.gems_broken}</b>깨진 보석</div>
        <div><b>{gems}</b>남은 보석</div>
      </div>
      {next && <p className="hm-helper">다음 상대: {next.name}{next.boss ? " (보스)" : ""}</p>}
      <div className="rd-actions">
        {gems > 0 ? <button className="hm-action" disabled={busy} onClick={start}>{busy ? "준비 중" : won ? "다음 전투" : "다시 도전"}</button>
          : <Link className="hm-action" href="/">운동하고 보석 모으기</Link>}
        <button className="hm-action hm-action-secondary" onClick={() => { setPhase("lobby"); setBattle(null); }}>토벌 마치기</button>
      </div>
      {message && <p className="hm-error" role="alert">{message}</p>}
    </section>;
  }

  // 토벌 정보를 못 불러온 경우 보석 0개로 보이지 않게 오류와 다시 시도만 보여 준다.
  if (!state) return <section className="rd-wrap rd-lobby">
    <header className="hm-page-head"><h1>토벌 정보를 불러오지 못했어요.</h1></header>
    <p className="hm-error" role="alert">{message ?? "잠시 후 다시 시도해 주세요."}</p>
    <div className="rd-actions"><button className="hm-action" onClick={() => { setMessage(null); void refresh(); }}>다시 불러오기</button></div>
  </section>;

  return <section className="rd-wrap rd-lobby">
    <header className="hm-page-head"><h1>보석 토벌</h1></header>
    <div className="rd-gems"><Gem state="polished" className="rd-gem" /><div><b>{gems}</b><span>남은 보석</span></div></div>
    <ul className="rd-rules">
      <li>룬을 한 번 새길 때마다 보석 1개를 써요.</li>
      <li>룬을 잘못 그리면 보석이 깨져요. 깨진 보석도 사라져요.</li>
      <li>보석이 0개가 되면 그 전투는 끝나요. 운동에서 세트를 하나 마칠 때마다 보석이 3~5개 생겨요.</li>
    </ul>
    {next && rules && <div className="rd-next">
      <p className="hm-eyebrow">{state?.stage}번째 상대{next.boss ? " · 보스" : ""}</p>
      <h2>{next.name} <Chip element={next.element} /></h2>
      <p className="hm-helper">약점 {weakOf(rules, next.element).map((e) => ELEMENTS[e].name).join(" · ") || "없음"}{resistOf(rules, next.element).length ? ` · 저항 ${resistOf(rules, next.element).map((e) => ELEMENTS[e].name).join(" · ")}` : ""}{next.element2 ? ` · 체력이 반 아래면 ${ELEMENTS[next.element2].name} 속성으로 바뀌어요` : ""}</p>
    </div>}
    <div className="rd-actions">
      {gems > 0 ? <button className="hm-action" disabled={busy} onClick={start}>{busy ? "준비 중" : "토벌 출전"}</button>
        : <Link className="hm-action" href="/">운동하고 보석 모으기</Link>}
    </div>
    {rules && <details className="rd-book"><summary>룬과 콤보 보기</summary>
      <div className="rd-runes">{rules.runes.map((r) => <div key={r.id}><Glyph id={r.id} color={runeColor(rules, r.id)} /><b>{r.spell}</b><span>{r.element ? ELEMENTS[r.element].name : "무속성"}{r.damage ? ` · 피해 ${r.damage}${r.hits > 1 ? `×${r.hits}` : ""}` : ""}</span></div>)}</div>
      <p className="hm-helper">물은 불을 끄고, 전기는 물을 타고 흐르고, 물은 전기를 합선시켜요. 빛과 어둠은 서로의 약점이고 불도 어둠에 강해요. 같은 속성끼리는 절반이에요.</p>
      <ul className="rd-combos">{rules.combos.map((c) => <li key={c.id}><b>{c.name}</b> <Chip element={c.a} /> + <Chip element={c.b} /></li>)}</ul>
    </details>}
    {message && <p className="hm-error" role="alert">{message}</p>}
  </section>;
}

function BattleScreen({ battle, rules, gems, onGems, onEnd }: { battle: Battle; rules: Rules; gems: number; onGems: (n: number) => void; onEnd: (b: Battle) => void }) {
  const fig = useRef<HTMLCanvasElement>(null), pad = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof createRaidEngine> | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [toast, setToast] = useState<string | null>(null), [banner, setBanner] = useState<{ text: string; color?: string } | null>(null);
  const [sound, setSound] = useState(true), soundRef = useRef(true);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const ending = useRef(false);

  const end = useCallback(async (reason: "fallen" | "retreat") => {
    if (ending.current) return; ending.current = true;
    const r = await raidCall("end", battle.id, { reason }, crypto.randomUUID());
    if (r.ok) onEnd((r.data as BattleReply).battle);
    else { const q = await raidCall("battle", battle.id); if (q.ok && q.data) onEnd(q.data as Battle); else { ending.current = false; setToast(r.message); } }
  }, [battle.id, onEnd]);

  useEffect(() => {
    if (!fig.current || !pad.current) return;
    let toastTimer = 0, bannerTimer = 0;
    engine.current = createRaidEngine(fig.current, pad.current, rules, battle, {
      cast: async (rune: RuneId | null, strokes: Stroke[]) => {
        const r = await raidCall("cast", battle.id, { rune, drawing: { strokes } }, crypto.randomUUID());
        if (r.ok) return r.data as CastResult;
        if (r.code === "NO_GEMS" || r.code === "INVALID_STATE") { const q = await raidCall("battle", battle.id); if (q.ok && q.data && (q.data as Battle).status !== "active") onEnd(q.data as Battle); }
        return { error: r.code, message: r.message };
      },
      fallen: () => void end("fallen"),
      ended: onEnd,
      hud: setHud,
      toast: (m) => { setToast(m); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => setToast(null), 1600); },
      banner: (text, color) => { setBanner({ text, color }); clearTimeout(bannerTimer); bannerTimer = window.setTimeout(() => setBanner(null), 1300); },
      gems: onGems,
      sound: () => soundRef.current,
    });
    return () => { clearTimeout(toastTimer); clearTimeout(bannerTimer); engine.current?.destroy(); engine.current = null; };
  }, [battle, rules, end, onEnd, onGems]);

  const enc = battle.encounter, element = hud?.element ?? battle.element;
  const weak = weakOf(rules, element), resist = resistOf(rules, element);
  return <section className="rd-battle">
    <div className="rd-hud">
      <button className="rd-icon" aria-label="전투에서 물러나기" onClick={() => setConfirmLeave(true)}><X size={20} aria-hidden="true" /></button>
      <div className="rd-gemcount" aria-label={`남은 보석 ${gems}개`}><Gem state="polished" className="rd-gem-sm" /><b>{gems}</b></div>
      <div className="rd-hp" aria-label={`내 체력 ${Math.ceil(hud?.hp ?? 100)}`}><i style={{ width: `${hud?.hp ?? 100}%` }} /><span>{hud?.shield ? "보호막 · " : ""}{Math.ceil(hud?.hp ?? 100)}</span></div>
      <button className="rd-icon" aria-label={sound ? "소리 끄기" : "소리 켜기"} onClick={() => { soundRef.current = !sound; setSound(!sound); }}>{sound ? <Volume2 size={20} aria-hidden="true" /> : <VolumeX size={20} aria-hidden="true" />}</button>
    </div>
    <div className="rd-fig">
      <canvas ref={fig} />
      <div className="rd-foe">
        <b>{enc.name}</b><Chip element={element} />
        {weak.length > 0 && <span className="rd-aff">약점 {weak.map((e) => <Chip key={e} element={e} />)}</span>}
        {resist.length > 0 && <span className="rd-aff">저항 {resist.map((e) => <Chip key={e} element={e} />)}</span>}
        <div className="rd-bars"><div><i style={{ width: `${Math.max(0, (hud?.enemyHp ?? battle.enemy_hp) / enc.hp * 100)}%` }} /></div><div className={`rd-atk ${hud?.winding ? "is-warn" : ""}`}><i style={{ width: `${(hud?.attackRatio ?? 0) * 100}%` }} /></div></div>
        <div className="rd-sts">{hud?.statuses.map((s) => <span key={s.label} style={{ "--c": s.color } as CSSProperties}>{s.label}</span>)}</div>
      </div>
      {hud?.link && <div className="rd-link"><Chip element={hud.link.element} /> 다음에 {hud.link.partners.map((e) => <Chip key={e} element={e} />)} 쓰면 콤보<i style={{ width: `${hud.link.ratio * 100}%` }} /></div>}
      {banner && <div className="rd-banner" style={{ color: banner.color }}>{banner.text}</div>}
    </div>
    <div className="rd-spells">{rules.runes.map((r) => {
      const cd = hud?.cooldowns[r.id], ready = hud?.comboReady[r.id];
      return <button key={r.id} className={`rd-stone ${ready ? "is-combo" : ""}`} style={{ "--g": runeColor(rules, r.id), "--p": cd ?? 0, "--cc": ready ?? "transparent" } as CSSProperties}
        aria-label={`${r.spell} 그리는 법 보기`} onClick={() => { engine.current?.showGuide(r.id); setToast(`${r.name} · ${r.spell}${r.element ? ` (${ELEMENTS[r.element].name})` : ""}`); }}>
        <Glyph id={r.id} color={runeColor(rules, r.id)} /><i />
      </button>;
    })}</div>
    <div className="rd-pad">
      <canvas ref={pad} aria-label="룬을 그리는 돌판" />
      {hud?.pending && <div className="rd-pending">보석에 새기는 중</div>}
      {toast && <div className="rd-toast" role="status">{toast}</div>}
    </div>
    {confirmLeave && <div className="rd-modal" role="dialog" aria-modal="true" aria-labelledby="rd-leave-title"><div>
      <h2 id="rd-leave-title">전투에서 물러날까요?</h2><p className="hm-description">이미 쓴 보석은 돌아오지 않아요. 이 상대는 다음에 다시 도전할 수 있어요.</p>
      <div className="rd-actions"><button className="hm-action" onClick={() => { setConfirmLeave(false); void end("retreat"); }}>물러나기</button><button className="hm-action hm-action-secondary" onClick={() => setConfirmLeave(false)}>계속 싸우기</button></div>
    </div></div>}
  </section>;
}
