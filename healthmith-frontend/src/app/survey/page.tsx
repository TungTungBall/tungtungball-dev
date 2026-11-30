import type { Metadata } from "next";
import { DetailedSurveyForm } from "./detailed-survey-form";
import { loadDetailedSurvey } from "./detailed-actions";
export const metadata: Metadata = { title: "사전조사 | 헬스미스" };
export default async function SurveyPage({searchParams}: {searchParams: Promise<{id?: string; focus?: string; from?: string}>}) {
  const {id, focus, from} = await searchParams;
  const result = await loadDetailedSurvey(id ?? null);
  const initial = result?.state === "saved" ? result.submission : null;
  // focus=limitations: 홈·완료 화면의 "불편한 곳이 생겼어요"에서 제한 부위 단계로 바로 연다. 저장본이 있을 때만 적용한다.
  return <DetailedSurveyForm key={`${id ?? "new"}-${focus ?? ""}`} initial={initial} focus={initial && focus === "limitations" ? "limitations" : null} returnTo={from === "profile" ? "profile" : "home"} loadError={result.state !== "saved" && result.state !== "not-found" && result.state !== "unauthorized" ? result.message : null} />;
}
