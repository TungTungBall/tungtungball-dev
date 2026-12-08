import type { RuneId } from "@/lib/healthmith/rune-recognizer";

/** 백엔드 /api/v2/raid 응답 형식. 값의 판정 기준은 DB 함수 public.raid_command/raid_query다. */
export type Element = "water" | "fire" | "bolt" | "light" | "dark";
export type Encounter = { id: string; name: string; element: Element; element2?: Element; hp: number; attack: number; interval_ms: number; boss: boolean };
export type RuneRule = { id: RuneId; name: string; spell: string; element: Element | null; kind: "attack" | "interrupt" | "defense" | "heal"; damage: number; hits: number; cooldown_ms: number };
export type ComboRule = { id: string; name: string; a: Element; b: Element; bonus?: number };
export type Rules = { version: string; combo_window_ms: number; chain_window_ms: number; runes: RuneRule[]; affinity: Record<Element, Partial<Record<Element, number>>>; combos: ComboRule[] };
export type Battle = {
  id: string; stage: number; status: "active" | "won" | "lost";
  end_reason: "defeated" | "out_of_gems" | "fallen" | "retreat" | "expired" | null;
  encounter: Encounter; enemy_hp: number; element: Element; phase: number; last_element: Element | null; last_element_at: string | null; chain: number;
  cooldowns: Partial<Record<RuneId, number>>; gems_cast: number; gems_broken: number; version: number; started_at: string; ended_at: string | null; server_time: string;
};
export type RaidState = { stage: number; next_encounter: Encounter; gems_available: number; gems_spent: number; active_battle: Battle | null; rules: Rules };
export type CastResult = {
  cast: { rune: RuneId | null; status: "applied" | "broken"; distance: number | null; quality: "perfect" | "good" | "faint" | null; element: Element | null; affinity: number | null; hits: number[]; damage: number; combo: { id: string; name: string; bonus: number } | null; chain: number | null };
  battle: Battle; gems_available: number;
};
export type BattleReply = { battle: Battle; gems_available: number };
