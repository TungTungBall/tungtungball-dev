import { castDelay, recognizeRune, RUNE_STROKES, type RuneId, type Stroke } from "@/lib/healthmith/rune-recognizer";
import type { Battle, CastResult, Element, Encounter, Rules } from "./contract";

/**
 * 토벌 전투 화면의 캔버스 엔진.
 * - 서버가 정하는 것: 룬 성공·실패, 보석 차감, 적 체력·속성, 콤보·연계 피해, 승패.
 * - 화면이 정하는 것: 적의 공격 시점과 내 체력, 보호막·치유·기절 같은 연출. 내 체력이 0이 되면 서버에 패배를 알린다.
 */
export const ELEMENTS: Record<Element, { name: string; color: string }> = {
  water: { name: "물", color: "#4aa8ff" }, fire: { name: "불", color: "#ff8a4c" }, bolt: { name: "전기", color: "#ffe45c" },
  light: { name: "빛", color: "#fff0a8" }, dark: { name: "어둠", color: "#b38bff" },
};
export const NEUTRAL_RUNE_COLORS: Partial<Record<RuneId, string>> = { uruz: "#e0a070", algiz: "#5be3c4", berkano: "#8ef08a" };
export const runeColor = (rules: Rules, id: RuneId) => {
  const element = rules.runes.find((r) => r.id === id)?.element;
  return element ? ELEMENTS[element].color : NEUTRAL_RUNE_COLORS[id] ?? "#fff";
};

type Look = { col: string; eye: string; tr: Partial<Record<"ears" | "snout" | "tusks" | "wavy" | "spikes" | "blocky" | "wings" | "fangs" | "horns", 1>> };
const LOOKS: Record<string, Look> = {
  frost_wolf: { col: "#a9bedb", eye: "#7ff", tr: { ears: 1, snout: 1 } }, bog_troll: { col: "#5f8a4a", eye: "#ff6", tr: { tusks: 1 } },
  shadow_wraith: { col: "#56498a", eye: "#f7f", tr: { wavy: 1 } }, flame_lizard: { col: "#c8502e", eye: "#ff0", tr: { spikes: 1 } },
  crystal_golem: { col: "#9aa6c4", eye: "#fff6b0", tr: { blocky: 1 } }, storm_bat: { col: "#5a4660", eye: "#ff5", tr: { wings: 1, ears: 1 } },
  thunder_snake: { col: "#4f7a9a", eye: "#fe4", tr: { fangs: 1 } }, ember_draugr: { col: "#6f6a6a", eye: "#f96", tr: { horns: 1 } },
  fenrir: { col: "#454a66", eye: "#f33", tr: { ears: 1, snout: 1 } }, jormungandr: { col: "#2f7473", eye: "#ff4", tr: { fangs: 1, spikes: 1 } },
  surtr: { col: "#9a2f1c", eye: "#fd4", tr: { horns: 1, spikes: 1 } }, hel: { col: "#3f3560", eye: "#9ff", tr: { wavy: 1, horns: 1 } },
};

export type HudState = {
  hp: number; shield: boolean; enemyHp: number; enemyMax: number; element: Element; winding: boolean; attackRatio: number;
  statuses: { label: string; color: string }[]; cooldowns: Partial<Record<RuneId, number>>; comboReady: Partial<Record<RuneId, string>>;
  link: { element: Element; partners: Element[]; ratio: number } | null; pending: boolean;
};
export type EngineHooks = {
  cast: (rune: RuneId | null, strokes: Stroke[]) => Promise<CastResult | { error: string; message: string }>;
  fallen: () => void;
  ended: (battle: Battle) => void;
  hud: (hud: HudState) => void;
  toast: (message: string) => void;
  banner: (message: string, color?: string) => void;
  gems: (count: number) => void;
  sound: () => boolean;
};

type Fx = { t: number; dur: number; delay?: number; fired?: boolean; done?: () => void; type: string; c?: string; x?: number; y?: number; vx?: number; vy?: number; s?: string; size?: number; ox?: number; k?: RuneId; cx?: number; cy?: number; sz?: number; x0?: number; y0?: number; x1?: number; y1?: number };

export function createRaidEngine(battleCanvas: HTMLCanvasElement, padCanvas: HTMLCanvasElement, rules: Rules, initial: Battle, hooks: EngineHooks) {
  const bx = battleCanvas.getContext("2d")!, px = padCanvas.getContext("2d")!;
  const enc: Encounter = initial.encounter;
  const look = LOOKS[enc.id] ?? { col: "#8a6a7a", eye: "#fdd", tr: {} };
  const foe = { hp: initial.enemy_hp, shownHp: initial.enemy_hp, max: enc.hp, element: initial.element, timer: 0, heavy: false, atkN: 0, warned: false,
    st: { slow: 0, stun: 0, frozen: 0, blind: 0 }, flash: 0, dead: 0 };
  const G = { hp: 100, shield: false, perfect: false, fx: [] as Fx[], shake: 0, strokes: [] as Stroke[], over: false, pending: false,
    cooldownEnds: {} as Partial<Record<RuneId, number>>, lastEl: initial.last_element, lastElAt: 0, guide: null as RuneId | null, guideT: 0,
    snow: Array.from({ length: 30 }, () => ({ x: Math.random(), y: Math.random(), r: .6 + Math.random() * 1.4, v: .03 + Math.random() * .05, w: Math.random() * 6 })) };
  let BW = 0, BH = 0, PW = 0, PH = 0, bg: HTMLCanvasElement | null = null, padBg: HTMLCanvasElement | null = null;
  let raf = 0, last = performance.now(), cur: Stroke | null = null, castTimer = 0, fadeT = 0, castWait = 0, hudT = 0, audio: AudioContext | null = null, alive = true;
  syncServer(initial);

  /* ---------- sound ---------- */
  function unlockAudio() { try { audio = audio ?? new AudioContext(); if (audio.state === "suspended") void audio.resume(); } catch { /* 소리 없이 진행 */ } }
  function sfx(kind: string) {
    if (!audio || !hooks.sound()) return;
    try {
      const n = audio.currentTime, ctx = audio;
      const tone = (f: number, d: number, type: OscillatorType, v: number, f2 = 0, dl = 0) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, n + dl); if (f2) o.frequency.exponentialRampToValueAtTime(f2, n + dl + d); g.gain.setValueAtTime(v, n + dl); g.gain.exponentialRampToValueAtTime(.001, n + dl + d); o.connect(g).connect(ctx.destination); o.start(n + dl); o.stop(n + dl + d + .03); };
      if (kind === "cast") tone(320, .16, "triangle", .07, 880);
      else if (kind === "hit") tone(170, .12, "square", .05, 70);
      else if (kind === "weak") { tone(520, .09, "square", .05, 300); tone(820, .14, "triangle", .06, 0, .05); }
      else if (kind === "combo") [523, 659, 784, 1046].forEach((f, i) => tone(f, .2, "triangle", .07, 0, i * .06));
      else if (kind === "hurt") tone(130, .28, "sawtooth", .07, 55);
      else if (kind === "block") tone(880, .14, "sine", .07, 1320);
      else if (kind === "break") { tone(1400, .05, "square", .05, 600); tone(300, .3, "sawtooth", .05, 90, .04); }
      else if (kind === "warn") { tone(460, .07, "square", .04); tone(460, .07, "square", .04, 0, .13); }
    } catch { /* 무시 */ }
  }
  const buzz = (ms: number) => { try { if (hooks.sound()) navigator.vibrate?.(ms); } catch { /* 무시 */ } };

  /* ---------- sizing & backgrounds ---------- */
  function size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    BW = battleCanvas.clientWidth; BH = battleCanvas.clientHeight; battleCanvas.width = BW * dpr; battleCanvas.height = BH * dpr; bx.setTransform(dpr, 0, 0, dpr, 0, 0);
    PW = padCanvas.clientWidth; PH = padCanvas.clientHeight; padCanvas.width = PW * dpr; padCanvas.height = PH * dpr; px.setTransform(dpr, 0, 0, dpr, 0, 0);
    bg = makeBg(dpr); padBg = makePadBg(dpr);
  }
  function makeBg(dpr: number) {
    const c = document.createElement("canvas"); c.width = BW * dpr; c.height = BH * dpr; const x = c.getContext("2d")!; x.scale(dpr, dpr);
    const g = x.createLinearGradient(0, 0, 0, BH); g.addColorStop(0, "#0b0306"); g.addColorStop(.5, "#2a0a14"); g.addColorStop(.8, "#5a1626"); g.addColorStop(1, "#7a2233"); x.fillStyle = g; x.fillRect(0, 0, BW, BH);
    for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(255,230,235,${.15 + Math.random() * .6})`; x.beginPath(); x.arc(Math.random() * BW, Math.random() * BH * .5, Math.random() < .1 ? 1.1 : .6, 0, 7); x.fill(); }
    const mx = BW * .8, my = BH * .3, mr = Math.max(12, Math.min(BW, BH) * .07);
    const halo = x.createRadialGradient(mx, my, mr, mx, my, mr * 3.2); halo.addColorStop(0, "rgba(255,150,170,.35)"); halo.addColorStop(1, "rgba(255,120,150,0)"); x.fillStyle = halo; x.beginPath(); x.arc(mx, my, mr * 3.2, 0, 7); x.fill();
    x.fillStyle = "#ffe3e8"; x.beginPath(); x.arc(mx, my, mr, 0, 7); x.fill();
    const ridge = (base: number, amp: number, top: string, bottom: string, step: number) => {
      const pts: [number, number][] = []; for (let X = -step; X <= BW + step; X += step) pts.push([X, base - Math.random() * amp]);
      const mg = x.createLinearGradient(0, base - amp, 0, BH); mg.addColorStop(0, top); mg.addColorStop(1, bottom); x.fillStyle = mg;
      x.beginPath(); x.moveTo(0, BH); pts.forEach(([a, b]) => x.lineTo(a, b)); x.lineTo(BW, BH); x.fill();
      x.fillStyle = "rgba(255,225,232,.55)";
      for (let i = 1; i < pts.length - 1; i++) { const [a, b] = pts[i]; if (b < pts[i - 1][1] && b < pts[i + 1][1]) { x.beginPath(); x.moveTo(a, b); x.lineTo(a + (pts[i + 1][0] - a) * .25, b + (pts[i + 1][1] - b) * .25); x.lineTo(a - (a - pts[i - 1][0]) * .25, b + (pts[i - 1][1] - b) * .25); x.fill(); } }
    };
    ridge(BH * .6, BH * .26, "#3a1020", "#24070f", Math.max(40, BW / 7)); ridge(BH * .74, BH * .14, "#22070f", "#160409", Math.max(30, BW / 10));
    const sg = x.createLinearGradient(0, BH * .78, 0, BH); sg.addColorStop(0, "#f3dde3"); sg.addColorStop(1, "#b98a97"); x.fillStyle = sg;
    x.beginPath(); x.moveTo(0, BH * .82); x.quadraticCurveTo(BW * .3, BH * .78, BW * .55, BH * .8); x.quadraticCurveTo(BW * .8, BH * .83, BW, BH * .79); x.lineTo(BW, BH); x.lineTo(0, BH); x.fill();
    return c;
  }
  function makePadBg(dpr: number) {
    const c = document.createElement("canvas"); c.width = PW * dpr; c.height = PH * dpr; const x = c.getContext("2d")!; x.scale(dpr, dpr);
    const cx = PW / 2, cy = PH / 2, R = Math.min(PW, PH) * .42;
    for (const [r, w] of [[R, 2], [R * .9, 1.2]] as const) { x.lineWidth = w; x.strokeStyle = "rgba(0,0,0,.45)"; x.beginPath(); x.arc(cx, cy + 1.2, r, 0, 7); x.stroke(); x.strokeStyle = "rgba(255,120,145,.14)"; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); }
    const ids = Object.keys(RUNE_STROKES) as RuneId[];
    for (let i = 0; i < 20; i++) {
      const a = i / 20 * Math.PI * 2, strokes = RUNE_STROKES[ids[i % ids.length]], sz = R * .09;
      x.save(); x.translate(cx + Math.cos(a) * R * .95, cy + Math.sin(a) * R * .95); x.rotate(a + Math.PI / 2);
      x.strokeStyle = "rgba(255,140,160,.16)"; x.lineWidth = 1.6; x.lineCap = "round";
      for (const st of strokes) { x.beginPath(); st.forEach(([u, v], j) => { const X = (u - 50) / 100 * sz, Y = (v - 50) / 100 * sz * 1.3; if (j) x.lineTo(X, Y); else x.moveTo(X, Y); }); x.stroke(); }
      x.restore();
    }
    return c;
  }

  /* ---------- server sync ---------- */
  function syncServer(b: Battle) {
    const offset = Date.parse(b.server_time) - Date.now();
    G.lastEl = b.last_element; G.lastElAt = b.last_element_at ? Date.parse(b.last_element_at) - offset : 0;
    const now = Date.now(); G.cooldownEnds = {};
    for (const [k, ms] of Object.entries(b.cooldowns) as [RuneId, number][]) if (ms > 0) G.cooldownEnds[k] = now + ms;
    if (b.element !== foe.element) { foe.element = b.element; hooks.banner(`${ELEMENTS[b.element].name} 속성으로 변했다!`, ELEMENTS[b.element].color); }
    foe.hp = b.enemy_hp;
  }
  const windOf = () => foe.heavy ? 2 : 1.2;
  const interval = () => enc.interval_ms / 1000;
  const winding = () => !foe.dead && foe.st.stun <= 0 && foe.st.frozen <= 0 && foe.timer >= interval() - windOf();
  const comboWith = (prev: Element | null, el: Element | null) => prev && el ? rules.combos.find((c) => (c.a === prev && c.b === el) || (c.a === el && c.b === prev)) ?? null : null;

  /* ---------- casting ---------- */
  async function resolve(strokes: Stroke[]) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    strokes.flat().forEach(([x, y]) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); });
    if (Math.max(maxX - minX, maxY - minY) < 30) { hooks.toast("조금 더 크게 그려 주세요"); return; }
    if (G.pending || G.over) return;
    // 서버가 받는 좌표 그대로 인식해야 화면과 서버의 거리가 같다.
    const payload = strokes.slice(-8).map((s) => (s.length > 400 ? s.filter((_, i) => i % Math.ceil(s.length / 400) === 0) : s).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as [number, number]));
    const rec = recognizeRune(payload);
    if (rec.rune && (G.cooldownEnds[rec.rune] ?? 0) > Date.now()) { hooks.toast(`${rules.runes.find((r) => r.id === rec.rune)?.spell} 재사용까지 ${Math.ceil(((G.cooldownEnds[rec.rune] ?? 0) - Date.now()) / 1000)}초`); return; }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, sz = Math.max(maxX - minX, maxY - minY);
    if (rec.rune) { G.fx.push({ t: 0, type: "rune", dur: .6, k: rec.rune, cx, cy, sz }); sfx("cast"); buzz(15); }
    const undo = rec.rune ? ward(rec.rune) : null;
    G.pending = true; pushHud();
    const res = await hooks.cast(rec.rune, payload);
    G.pending = false;
    if (!alive) return;
    if ("error" in res) { undo?.(); hooks.toast(res.message); pushHud(); return; }
    if (res.cast.status === "broken") undo?.();
    apply(res, { cx, cy });
  }

  // 보호막·치유는 화면이 정하는 효과라 서버 응답을 기다리지 않고 바로 건다. 시전이 거절되면 되돌린다.
  function ward(rune: RuneId): (() => void) | null {
    if (rune === "algiz") {
      const had = G.shield, hadPerfect = G.perfect, color = runeColor(rules, rune);
      G.shield = true; G.perfect = winding(); G.fx.push({ t: 0, type: "ward", dur: .8, c: color });
      if (G.perfect) floatT(BW / 2, BH * .8, "타이밍 완벽!", color);
      return () => { if (G.shield) { G.shield = had; G.perfect = hadPerfect; } };
    }
    if (rune === "berkano") {
      const gain = Math.min(100 - G.hp, 25), color = runeColor(rules, rune);
      G.hp += gain; G.fx.push({ t: 0, type: "heal", dur: .9, c: color }); floatT(BW / 2, BH * .85, "+25", color);
      return () => { G.hp = Math.max(1, G.hp - gain); };
    }
    return null;
  }

  function apply(res: CastResult, at: { cx: number; cy: number }) {
    const { cast, battle } = res, ex = BW / 2, ey = BH * .55;
    hooks.gems(res.gems_available);
    if (cast.status === "broken") {
      G.fx.push({ t: 0, type: "shatter", dur: .8, x: at.cx, y: at.cy });
      hooks.toast(cast.rune ? "룬이 어긋나 보석이 깨졌어요" : "알 수 없는 룬이라 보석이 깨졌어요"); sfx("break"); buzz(80);
      syncServer(battle); afterServer(battle); return;
    }
    const rune = cast.rune!, color = runeColor(rules, rune), quality = cast.quality === "perfect" ? "완벽!" : cast.quality === "good" ? "좋아요" : "흐릿해요";
    const spell = rules.runes.find((r) => r.id === rune);
    hooks.toast(`${spell?.spell ?? rune} · ${quality}`);
    const showHits = (offset = 0) => {
      cast.hits.forEach((h, i) => setTimeout(() => {
        if (!alive) return; foe.flash = .12;
        floatT(BW / 2 + (Math.random() - .5) * 70, BH * .42, String(h), (cast.affinity ?? 1) > 1 ? "#ffd25a" : (cast.affinity ?? 1) < 1 ? "#aab2c8" : "#fff", (cast.affinity ?? 1) > 1 ? 28 : 22);
        if (i === 0) { if ((cast.affinity ?? 1) > 1) floatT(BW / 2, BH * .3, "약점!", "#ffd25a"); else if ((cast.affinity ?? 1) < 1) floatT(BW / 2, BH * .3, "저항", "#aab2c8"); sfx((cast.affinity ?? 1) > 1 ? "weak" : "hit"); }
        burst(ex + (i - (cast.hits.length - 1) / 2) * 20, ey, color, 14);
      }, offset + i * 180));
    };
    switch (rune) {
      case "kenaz": case "laguz": case "isa":
        G.fx.push({ t: 0, type: "proj", dur: .32, c: color, x0: BW / 2, y0: BH + 10, x1: ex, y1: ey }); showHits(320);
        if (rune === "isa") setTimeout(() => { foe.st.frozen = Math.max(foe.st.frozen, 3); floatT(ex, ey - 60, "얼었다!", color); }, 320);
        break;
      case "tiwaz": G.fx.push({ t: 0, type: "spear", dur: .25, c: color }); showHits(250); break;
      case "thurisaz": G.fx.push({ t: 0, type: "bolt", dur: .35, c: color }); G.shake = .25; showHits(0); break;
      case "sowilo": G.fx.push({ t: 0, type: "beam", dur: .7, c: color }); showHits(250); break;
      case "hagalaz": for (let i = 0; i < 3; i++) G.fx.push({ t: 0, type: "hail", dur: .4, delay: i * .18, c: color, ox: (i - 1) * 28 }); showHits(400); break;
      case "uruz": {
        G.fx.push({ t: 0, type: "spikes", dur: .5, c: color }); G.shake = .2; showHits(0);
        if (winding()) { foe.st.stun = Math.max(foe.st.stun, 1); floatT(ex, ey - 70, "끊어냈다!", color); } else floatT(ex, ey - 70, "공격 지연", color);
        foe.timer = 0; foe.warned = false; break;
      }
      // algiz·berkano는 시전 순간 ward()에서 이미 걸었다.
    }
    if (cast.combo) {
      const c = rules.combos.find((v) => v.id === cast.combo!.id), ccol = c ? ELEMENTS[c.b].color : "#fff";
      hooks.banner(cast.chain && cast.chain > 1 ? `${cast.combo.name} 콤보! 연계 ×${cast.chain}` : `${cast.combo.name} 콤보!`, ccol);
      G.fx.push({ t: 0, type: "ring", dur: .7, c: ccol }); sfx("combo"); buzz(40);
      if (cast.combo.id === "shock") foe.st.stun = Math.max(foe.st.stun, 2);
      if (cast.combo.id === "steam") foe.st.blind = 1;
      if (cast.combo.id === "chill") foe.st.slow = Math.max(foe.st.slow, 5);
      if (cast.combo.id === "mud") { foe.timer *= .5; foe.st.slow = Math.max(foe.st.slow, 4); }
      if (cast.combo.bonus > 0) setTimeout(() => { if (alive) floatT(BW / 2, BH * .36, `${cast.combo!.name} +${cast.combo!.bonus}`, ccol, 20); }, 450);
    }
    setTimeout(() => { if (!alive) return; syncServer(battle); afterServer(battle); }, 350);
  }

  function afterServer(b: Battle) {
    if (b.status === "active") { pushHud(); return; }
    G.over = true; if (b.status === "won") foe.dead = .001;
    pushHud(); setTimeout(() => { if (alive) hooks.ended(b); }, b.status === "won" ? 1000 : 600);
  }

  function enemyAttack() {
    const heavy = foe.heavy; foe.atkN++; foe.heavy = enc.boss && foe.atkN % 3 === 2; foe.warned = false;
    if (foe.st.blind) { foe.st.blind = 0; floatT(BW / 2, BH * .85, "빗나감!", "#4aa8ff"); sfx("block"); return; }
    if (G.shield) {
      G.shield = false; G.fx.push({ t: 0, type: "ward", dur: .6, c: "#5be3c4" });
      if (G.perfect) { G.perfect = false; foe.st.stun = Math.max(foe.st.stun, 1.5); floatT(BW / 2, BH * .85, "완벽 방어! 적이 휘청여요", "#5be3c4", 20); sfx("block"); buzz(30); }
      else { floatT(BW / 2, BH * .85, "막았다!", "#5be3c4"); sfx("block"); }
      return;
    }
    const dmg = enc.attack * (heavy ? 2 : 1); G.hp = Math.max(0, G.hp - dmg); G.shake = heavy ? .5 : .3;
    G.fx.push({ t: 0, type: "claw", dur: .4 }); floatT(BW / 2, BH * .85, `-${dmg}`, "#ff6161", heavy ? 26 : 18); sfx("hurt"); buzz(heavy ? 120 : 60);
    padCanvas.parentElement?.classList.add("is-hurt"); setTimeout(() => padCanvas.parentElement?.classList.remove("is-hurt"), 300);
    if (G.hp <= 0 && !G.over) { G.over = true; pushHud(); hooks.fallen(); }
  }

  const burst = (x: number, y: number, c: string, n: number) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 160; G.fx.push({ t: 0, type: "pt", dur: .5 + Math.random() * .4, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, c }); } };
  const floatT = (x: number, y: number, s: string, c: string, size = 18) => G.fx.push({ t: 0, type: "txt", dur: .9, x, y, s, c, size });

  /* ---------- hud ---------- */
  function pushHud() {
    const now = Date.now(), live = !!G.lastEl && now - G.lastElAt < rules.combo_window_ms && !G.over;
    const cooldowns: Partial<Record<RuneId, number>> = {}, comboReady: Partial<Record<RuneId, string>> = {};
    for (const r of rules.runes) {
      const left = (G.cooldownEnds[r.id] ?? 0) - now; if (left > 0) cooldowns[r.id] = left / r.cooldown_ms;
      const combo = live && left <= 0 ? comboWith(G.lastEl, r.element) : null; if (combo) comboReady[r.id] = ELEMENTS[combo.b === r.element ? combo.b : combo.a].color;
    }
    const s = foe.st, statuses = ([[s.frozen, "얼어붙음", "#9fe0ff"], [s.stun, "기절", "#ffe45c"], [s.slow, "느려짐", "#9fe0ff"], [s.blind, "시야 가림", "#4aa8ff"]] as const)
      .filter(([v]) => v > 0).map(([v, label, color]) => ({ label: label === "시야 가림" ? label : `${label} ${Math.ceil(v)}초`, color }));
    const partners = live && G.lastEl ? [...new Set(rules.combos.filter((c) => c.a === G.lastEl || c.b === G.lastEl).map((c) => c.a === G.lastEl ? c.b : c.a))] : [];
    hooks.hud({ hp: G.hp, shield: G.shield, enemyHp: foe.hp, enemyMax: foe.max, element: foe.element, winding: winding(), attackRatio: Math.min(1, foe.timer / interval()),
      statuses, cooldowns, comboReady, link: live && G.lastEl ? { element: G.lastEl, partners, ratio: 1 - (now - G.lastElAt) / rules.combo_window_ms } : null, pending: G.pending });
  }

  /* ---------- loop ---------- */
  function loop(ts: number) {
    if (!alive) return;
    const dt = Math.min(.05, (ts - last) / 1000); last = ts;
    if (!G.over && !foe.dead) {
      const s = foe.st; for (const k of ["slow", "stun", "frozen"] as const) if (s[k] > 0) s[k] = Math.max(0, s[k] - dt);
      if (s.stun <= 0 && s.frozen <= 0) {
        foe.timer += dt * (s.slow > 0 ? .5 : 1);
        if (foe.timer < interval() - windOf()) foe.warned = false;
        else if (!foe.warned) { foe.warned = true; sfx("warn"); if (foe.heavy) hooks.banner(`${enc.name}이(가) 힘을 모은다!`, "#ff6161"); }
        if (foe.timer >= interval()) { foe.timer = 0; enemyAttack(); }
      }
    }
    if (G.guideT > 0) G.guideT -= dt;
    foe.shownHp += (foe.hp - foe.shownHp) * Math.min(1, dt * 8);
    hudT += dt; if (hudT > .1) { hudT = 0; pushHud(); }
    drawBattle(dt, ts / 1000); drawPad(dt);
    raf = requestAnimationFrame(loop);
  }

  function drawBattle(dt: number, tt: number) {
    const x = bx; x.save(); x.clearRect(0, 0, BW, BH);
    if (G.shake > 0) { G.shake -= dt; x.translate((Math.random() - .5) * 14 * G.shake / .3, (Math.random() - .5) * 14 * G.shake / .3); }
    if (bg) x.drawImage(bg, 0, 0, BW, BH);
    const s = Math.min(BW * .2, BH * .24) * (enc.boss ? 1.3 : 1);
    let a = 1; if (foe.dead) { foe.dead += dt; a = Math.max(0, 1 - foe.dead / .8); }
    x.globalAlpha = a; drawFoe(x, BW / 2, BH * .58, s, tt); x.globalAlpha = 1; if (foe.flash > 0) foe.flash -= dt;
    x.fillStyle = "rgba(255,235,240,.7)";
    for (const p of G.snow) { p.y += p.v * dt; if (p.y > 1) { p.y = 0; p.x = Math.random(); } x.beginPath(); x.arc(((p.x + Math.sin(tt * .6 + p.w) * .015) % 1) * BW, p.y * BH, p.r, 0, 7); x.fill(); }
    for (const e of G.fx) drawFx(x, e, dt); G.fx = G.fx.filter((e) => e.t < e.dur + (e.delay ?? 0));
    x.restore();
  }

  function shade(hex: string, amt: number) {
    const v = hex.length === 4 ? hex.slice(1).split("").map((h) => h + h).join("") : hex.slice(1), n = parseInt(v, 16);
    let r = n >> 16, g = n >> 8 & 255, b = n & 255; const f = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (f - r) * p); g = Math.round(g + (f - g) * p); b = Math.round(b + (f - b) * p); return `rgb(${r},${g},${b})`;
  }

  function drawFoe(x: CanvasRenderingContext2D, cx: number, cy: number, s: number, t: number) {
    const tr = look.tr, col = look.col; cy += Math.sin(t * 2.2) * s * .05;
    if (winding()) {
      cx += Math.sin(t * 50) * (foe.heavy ? 4 : 2); x.save(); x.fillStyle = `rgba(255,60,60,${.18 + .12 * Math.sin(t * 18)})`; x.beginPath(); x.arc(cx, cy, s * 1.35, 0, 7); x.fill();
      x.font = `800 ${Math.round(s * .6)}px sans-serif`; x.textAlign = "center"; x.fillStyle = "#ff5d5d"; x.strokeStyle = "rgba(0,0,0,.6)"; x.lineWidth = 4;
      const bang = foe.heavy ? "!!" : "!"; x.strokeText(bang, cx, cy - s * 1.3); x.fillText(bang, cx, cy - s * 1.3); x.restore();
    }
    x.fillStyle = "rgba(0,0,0,.3)"; x.beginPath(); x.ellipse(cx, cy + s * .95, s * .85, s * .16, 0, 0, 7); x.fill();
    if (tr.wings) { const fl = Math.sin(t * 9) * s * .25; x.fillStyle = shade(col, -.3); for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx + d * s * .5, cy - s * .2); x.lineTo(cx + d * s * 1.7, cy - s * .7 + fl); x.lineTo(cx + d * s * 1.4, cy + s * .1 + fl * .5); x.lineTo(cx + d * s * 1.1, cy - s * .05); x.lineTo(cx + d * s * .6, cy + s * .3); x.fill(); } }
    if (foe.flash > 0) x.filter = "brightness(2.2)";
    const g = x.createRadialGradient(cx - s * .35, cy - s * .45, s * .1, cx, cy, s * 1.1); g.addColorStop(0, shade(col, .35)); g.addColorStop(.55, col); g.addColorStop(1, shade(col, -.45)); x.fillStyle = g;
    x.beginPath();
    if (tr.blocky) x.roundRect(cx - s * .85, cy - s * .85, s * 1.7, s * 1.75, s * .2);
    else if (tr.wavy) { x.moveTo(cx - s * .8, cy + s * .8); x.bezierCurveTo(cx - s * .95, cy - s * 1.3, cx + s * .95, cy - s * 1.3, cx + s * .8, cy + s * .8); for (let i = 4; i >= 0; i--) { const X = cx - s * .8 + i * s * .4; x.quadraticCurveTo(X + s * .2, cy + s * (1.05 + Math.sin(t * 4 + i) * .08), X, cy + s * .8); } }
    else x.ellipse(cx, cy, s * .88, s * .92, 0, 0, 7);
    x.fill(); x.strokeStyle = "rgba(8,6,26,.55)"; x.lineWidth = Math.max(2, s * .045); x.stroke();
    x.save(); x.strokeStyle = "rgba(255,255,255,.28)"; x.lineWidth = s * .06; x.lineCap = "round"; x.beginPath(); x.arc(cx, cy, s * .74, Math.PI * 1.12, Math.PI * 1.42); x.stroke(); x.restore();
    x.fillStyle = shade(col, -.25);
    if (tr.ears) for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx + d * s * .25, cy - s * .75); x.lineTo(cx + d * s * .62, cy - s * 1.35); x.lineTo(cx + d * s * .75, cy - s * .55); x.fill(); }
    if (tr.horns) { x.strokeStyle = "#e8dcc0"; x.lineWidth = s * .12; x.lineCap = "round"; for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx + d * s * .45, cy - s * .7); x.quadraticCurveTo(cx + d * s * 1.05, cy - s * .95, cx + d * s * .85, cy - s * 1.45); x.stroke(); } }
    if (tr.spikes) for (let i = -2; i <= 2; i++) { x.beginPath(); x.moveTo(cx + i * s * .3 - s * .12, cy - s * .82 + Math.abs(i) * s * .12); x.lineTo(cx + i * s * .3, cy - s * 1.15 + Math.abs(i) * s * .14); x.lineTo(cx + i * s * .3 + s * .12, cy - s * .82 + Math.abs(i) * s * .12); x.fill(); }
    x.filter = "none";
    const ey = cy - s * .2, es = s * .11; x.shadowColor = look.eye; x.shadowBlur = 14; x.fillStyle = look.eye;
    for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx + d * s * .12, ey - es * .6); x.lineTo(cx + d * s * .42, ey - es * 1.1); x.lineTo(cx + d * s * .38, ey + es * .8); x.closePath(); x.fill(); }
    x.shadowBlur = 0;
    if (tr.snout) { x.fillStyle = shade(col, .15); x.beginPath(); x.ellipse(cx, cy + s * .2, s * .32, s * .22, 0, 0, 7); x.fill(); x.fillStyle = "#1a1a22"; x.beginPath(); x.ellipse(cx, cy + s * .1, s * .1, s * .07, 0, 0, 7); x.fill(); }
    if (tr.tusks || tr.fangs) { x.fillStyle = "#f4efe0"; const up = tr.tusks ? -1 : 1; for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx + d * s * .18, cy + s * .3); x.lineTo(cx + d * s * .3, cy + s * .3 + up * s * .28); x.lineTo(cx + d * s * .32, cy + s * .3); x.fill(); } }
    if (!tr.snout) { x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = s * .05; x.beginPath(); x.moveTo(cx - s * .25, cy + s * .3); x.quadraticCurveTo(cx, cy + s * .42, cx + s * .25, cy + s * .3); x.stroke(); }
    const st = foe.st; x.save();
    if (st.frozen > 0) { x.fillStyle = "rgba(150,220,255,.35)"; x.strokeStyle = "rgba(220,245,255,.9)"; x.lineWidth = 2; x.beginPath(); for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, r = s * (1.05 + (i % 2) * .15); x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } x.closePath(); x.fill(); x.stroke(); }
    if (st.stun > 0) { x.fillStyle = "#ffe45c"; for (let i = 0; i < 3; i++) { const a = t * 4 + i * 2.1; x.beginPath(); x.arc(cx + Math.cos(a) * s * .5, cy - s * 1.15 + Math.sin(a) * s * .12, s * .07, 0, 7); x.fill(); } }
    if (st.slow > 0 && st.frozen <= 0) { x.strokeStyle = "rgba(159,224,255,.75)"; x.lineWidth = 2; x.setLineDash([4, 6]); x.beginPath(); x.ellipse(cx, cy + s * .95, s * .95, s * .2, 0, 0, 7); x.stroke(); x.setLineDash([]); }
    if (st.blind) { x.fillStyle = "rgba(225,232,242,.28)"; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(cx + Math.sin(t + i * 1.5) * s * .5, cy - s * .25 + Math.cos(t * .8 + i) * s * .2, s * .36, 0, 7); x.fill(); } }
    x.restore();
  }

  function drawFx(x: CanvasRenderingContext2D, e: Fx, dt: number) {
    if (e.delay && e.delay > 0) { e.delay -= dt; return; }
    e.t += dt; const p = Math.min(1, e.t / e.dur), cx = BW / 2, cy = BH * .55, c = e.c ?? "#fff";
    if (p >= 1 && e.done && !e.fired) { e.fired = true; e.done(); }
    x.save();
    switch (e.type) {
      case "proj": { const X = e.x0! + (e.x1! - e.x0!) * p, Y = e.y0! + (e.y1! - e.y0!) * p; x.shadowColor = c; x.shadowBlur = 20; x.fillStyle = c; for (let i = 0; i < 6; i++) { x.globalAlpha = 1 - i / 6; x.beginPath(); x.arc(X - (e.x1! - e.x0!) * i * .03, Y - (e.y1! - e.y0!) * i * .03, 9 - i, 0, 7); x.fill(); } break; }
      case "spear": { const Y = BH + 40 - (BH + 40 - cy) * p; x.strokeStyle = c; x.shadowColor = c; x.shadowBlur = 16; x.lineWidth = 5; x.beginPath(); x.moveTo(cx, Y + 90); x.lineTo(cx, Y); x.stroke(); x.fillStyle = "#fff"; x.beginPath(); x.moveTo(cx - 10, Y + 16); x.lineTo(cx, Y - 8); x.lineTo(cx + 10, Y + 16); x.fill(); break; }
      case "bolt": { x.globalAlpha = 1 - p; x.strokeStyle = c; x.shadowColor = c; x.shadowBlur = 24; x.lineWidth = 5; x.beginPath(); x.moveTo(cx, 0); for (let Y = 0; Y < cy; Y += cy / 7) x.lineTo(cx + (Math.random() - .5) * 50, Y); x.lineTo(cx, cy); x.stroke(); x.fillStyle = `rgba(255,250,200,${.25 * (1 - p)})`; x.fillRect(0, 0, BW, BH); break; }
      case "beam": { const w = 60 * Math.sin(p * Math.PI), g = x.createLinearGradient(cx - w, 0, cx + w, 0); g.addColorStop(0, "transparent"); g.addColorStop(.5, "rgba(255,245,200,.95)"); g.addColorStop(1, "transparent"); x.fillStyle = g; x.fillRect(cx - w, 0, w * 2, cy + 40); break; }
      case "hail": { const Y = -20 + (cy + 20) * p, X = cx + (e.ox ?? 0); x.fillStyle = c; x.shadowColor = "#fff"; x.shadowBlur = 10; x.beginPath(); x.moveTo(X, Y - 14); x.lineTo(X + 8, Y); x.lineTo(X, Y + 10); x.lineTo(X - 8, Y); x.fill(); break; }
      case "spikes": { const h = Math.sin(p * Math.PI) * BH * .25, gy = BH * .84; x.fillStyle = c; for (let i = -3; i <= 3; i++) { x.beginPath(); x.moveTo(cx + i * 26 - 12, gy); x.lineTo(cx + i * 26, gy - h * (1 - Math.abs(i) * .18)); x.lineTo(cx + i * 26 + 12, gy); x.fill(); } break; }
      case "ward": { x.globalAlpha = 1 - p; x.strokeStyle = c; x.lineWidth = 4; x.shadowColor = c; x.shadowBlur = 18; x.beginPath(); x.arc(cx, BH + 30, 60 + p * 120, Math.PI, 0); x.stroke(); break; }
      case "heal": { x.fillStyle = c; for (let i = 0; i < 10; i++) { x.globalAlpha = 1 - p; x.beginPath(); x.arc(cx + Math.sin(i * 2.1) * BW * .3, BH - p * BH * .5 - i * 8, 3, 0, 7); x.fill(); } break; }
      case "claw": { x.globalAlpha = 1 - p; x.strokeStyle = "#ff4d5e"; x.lineWidth = 6; x.lineCap = "round"; for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(BW * .3 + i * 30, BH * .25); x.lineTo(BW * .3 + i * 30 + BW * .3 * Math.min(1, p * 3), BH * .25 + BH * .5 * Math.min(1, p * 3)); x.stroke(); } x.fillStyle = `rgba(255,40,60,${.2 * (1 - p)})`; x.fillRect(0, 0, BW, BH); break; }
      case "ring": { x.globalAlpha = 1 - p; x.strokeStyle = c; x.lineWidth = 6 * (1 - p) + 1; x.shadowColor = c; x.shadowBlur = 20; x.beginPath(); x.arc(cx, cy, 20 + p * BW * .35, 0, 7); x.stroke(); break; }
      case "pt": { e.x! += e.vx! * dt; e.y! += e.vy! * dt; e.vy! += 300 * dt; x.globalAlpha = 1 - p; x.fillStyle = c; x.fillRect(e.x! - 2, e.y! - 2, 4, 4); break; }
      case "txt": { x.globalAlpha = 1 - p * p; x.fillStyle = c; x.font = `800 ${e.size}px sans-serif`; x.textAlign = "center"; x.lineWidth = 4; x.strokeStyle = "rgba(0,0,0,.6)"; x.strokeText(e.s!, e.x!, e.y! - p * 40); x.fillText(e.s!, e.x!, e.y! - p * 40); break; }
    }
    x.restore();
  }

  function strokeRune(x: CanvasRenderingContext2D, k: RuneId, cx: number, cy: number, sz: number, col: string, w: number) {
    const sc = sz / 100; x.strokeStyle = col; x.lineWidth = w; x.lineCap = "round"; x.lineJoin = "round";
    for (const st of RUNE_STROKES[k]) { x.beginPath(); st.forEach(([a, b], i) => { const X = cx + (a - 50) * sc, Y = cy + (b - 50) * sc; if (i) x.lineTo(X, Y); else x.moveTo(X, Y); }); x.stroke(); }
  }

  function drawPad(dt: number) {
    const x = px; x.clearRect(0, 0, PW, PH); if (padBg) x.drawImage(padBg, 0, 0, PW, PH);
    if (G.guide && G.guideT > 0) { x.save(); x.globalAlpha = Math.min(1, G.guideT) * .35; x.setLineDash([2, 14]); strokeRune(x, G.guide, PW / 2, PH / 2, Math.min(PW, PH) * .62, "#fff", 14); x.restore(); }
    const fade = fadeT ? Math.max(.35, 1 - (performance.now() - fadeT) / 600) : 1;
    x.save(); x.globalAlpha = fade; x.lineCap = "round"; x.lineJoin = "round";
    for (const [w, col, blur] of [[11, "rgba(255,77,109,.5)", 20], [4, "#ffe6eb", 8]] as const) {
      x.lineWidth = w; x.strokeStyle = col; x.shadowColor = "#ff4d6d"; x.shadowBlur = blur;
      for (const s of G.strokes) { x.beginPath(); s.forEach(([a, b], i) => { if (i) x.lineTo(a, b); else x.moveTo(a, b); }); x.stroke(); }
    }
    if (cur && cur.length) { const [tx, ty] = cur[cur.length - 1], tg = x.createRadialGradient(tx, ty, 0, tx, ty, 22); tg.addColorStop(0, "rgba(255,220,228,.9)"); tg.addColorStop(1, "rgba(255,77,109,0)"); x.fillStyle = tg; x.beginPath(); x.arc(tx, ty, 22, 0, 7); x.fill(); }
    x.restore();
    // 시전까지 남은 시간. 이 막대가 사라지기 전에 다음 획을 그으면 같은 룬으로 이어진다.
    if (!cur && fadeT && G.strokes.length && castWait) {
      const left = Math.max(0, 1 - (performance.now() - fadeT) / castWait);
      x.fillStyle = "#ff4d6d"; x.fillRect(PW * (1 - left) / 2, PH - 4, PW * left, 4);
    }
    for (const e of G.fx) {
      if (e.type === "rune") { const p = e.t / e.dur; x.save(); x.globalAlpha = 1 - p; const col = runeColor(rules, e.k!); x.shadowColor = col; x.shadowBlur = 30; strokeRune(x, e.k!, e.cx!, e.cy! - p * 20, e.sz! * (1 + p * .2), col, 9); x.restore(); }
      if (e.type === "shatter") {
        const p = e.t / e.dur; x.save(); x.globalAlpha = 1 - p; x.fillStyle = "#ff3d5f"; x.shadowColor = "#ff3d5f"; x.shadowBlur = 12;
        for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, r = 8 + p * 70; x.beginPath(); x.moveTo(e.x! + Math.cos(a) * r, e.y! + Math.sin(a) * r); x.lineTo(e.x! + Math.cos(a + .25) * (r + 10), e.y! + Math.sin(a + .25) * (r + 10)); x.lineTo(e.x! + Math.cos(a - .2) * (r + 6), e.y! + Math.sin(a - .2) * (r + 6)); x.fill(); }
        x.restore();
      }
    }
    void dt;
  }

  /* ---------- input ---------- */
  const point = (e: PointerEvent): [number, number] => { const b = padCanvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const down = (e: PointerEvent) => { if (G.over) return; e.preventDefault(); unlockAudio(); padCanvas.setPointerCapture(e.pointerId); clearTimeout(castTimer); G.guideT = Math.min(G.guideT, .4); cur = [point(e)]; G.strokes.push(cur); fadeT = 0; };
  const move = (e: PointerEvent) => { if (!cur) return; const p = point(e), l = cur[cur.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 2) cur.push(p); };
  // 앞 시전의 서버 응답을 기다리는 중이면 그림을 버리지 않고 응답 뒤에 시전한다.
  const fire = () => {
    if (G.pending && !G.over) { castTimer = window.setTimeout(fire, 100); return; }
    const st = G.strokes.filter((s) => s.length > 1); G.strokes = []; fadeT = 0; if (st.length) void resolve(st);
  };
  const up = () => {
    if (!cur) return; cur = null; clearTimeout(castTimer); fadeT = performance.now();
    const strokes = G.strokes.filter((s) => s.length > 1);
    castWait = strokes.length ? castDelay(strokes) : 0;
    castTimer = window.setTimeout(fire, castWait);
  };
  padCanvas.addEventListener("pointerdown", down); padCanvas.addEventListener("pointermove", move); padCanvas.addEventListener("pointerup", up); padCanvas.addEventListener("pointercancel", up);
  const observer = new ResizeObserver(() => size()); observer.observe(battleCanvas); observer.observe(padCanvas);
  size(); pushHud(); raf = requestAnimationFrame(loop);

  return {
    showGuide(k: RuneId) { G.guide = k; G.guideT = 3.5; },
    destroy() {
      alive = false; cancelAnimationFrame(raf); clearTimeout(castTimer); observer.disconnect();
      padCanvas.removeEventListener("pointerdown", down); padCanvas.removeEventListener("pointermove", move); padCanvas.removeEventListener("pointerup", up); padCanvas.removeEventListener("pointercancel", up);
      void audio?.close().catch(() => undefined);
    },
  };
}
