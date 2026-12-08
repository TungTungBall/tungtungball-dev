"use server";
import { getUserSession } from "@/config/session";
import { fetchBackendApi } from "@/lib/backend-api";
import { UUID_PATTERN } from "@/lib/healthmith/intake-contract";

export type RaidResult = { ok: true; data: unknown } | { ok: false; code: string; message: string; uncertain: boolean };
const messages: Record<string, string> = {
  UNAUTHORIZED: "로그인 후 이용해 주세요.",
  NO_GEMS: "남은 보석이 없어요. 운동으로 보석을 모아 오세요.",
  ACTIVE_BATTLE: "진행 중인 전투가 있어요. 이어서 싸워요.",
  COOLDOWN_ACTIVE: "아직 다시 쓸 수 없는 룬이에요.",
  INVALID_STATE: "이미 끝난 전투예요.",
  NOT_FOUND: "전투를 찾을 수 없어요.",
};

/** 토벌 API 호출. 브라우저는 백엔드 주소·토큰을 모르고 Next.js 서버가 대신 요청한다. */
export async function raidCall(operation: "state" | "battle" | "start" | "cast" | "end", id: string | null = null, body: unknown = undefined, key?: string): Promise<RaidResult> {
  if ((id !== null && !UUID_PATTERN.test(id)) || (key !== undefined && !UUID_PATTERN.test(key)) || (body === undefined) !== (operation === "state" || operation === "battle"))
    return { ok: false, code: "INVALID_INPUT", message: "요청을 확인해 주세요.", uncertain: false };
  const session = await getUserSession();
  if (session.state !== "authenticated") return { ok: false, code: "UNAUTHORIZED", message: messages.UNAUTHORIZED, uncertain: false };
  try {
    const response = await fetchBackendApi(`v2/raid/${operation}${id ? `?id=${id}` : ""}`, session.accessToken, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data: unknown = await response.json();
    if (response.ok) return { ok: true, data };
    const code = typeof data === "object" && data !== null && "code" in data ? String(data.code) : "FAILED";
    return { ok: false, code, message: messages[code] ?? "요청을 처리하지 못했어요. 상태를 다시 확인해 주세요.", uncertain: response.status >= 500 };
  } catch {
    return { ok: false, code: "NETWORK", message: "처리 결과를 확인하지 못했어요. 다시 확인해 주세요.", uncertain: body !== undefined };
  }
}
