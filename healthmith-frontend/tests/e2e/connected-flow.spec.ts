import { expect, test } from "@playwright/test";

// CI에는 실제 로그인·DB·Gemini 설정을 넣지 않는다. 이 파일은 진입 경로와
// 비로그인·잘못된 주소의 화면을 검사하며 실제 외부 서비스 검증을 대신하지 않는다.
// 2026-11-24 UX 정리: 비로그인 홈은 조건 입력(저장 불가) 대신 로그인 후 홈 복귀를 안내한다.
test("비로그인 홈은 로그인 후 홈으로 돌아오게 안내하고 예시·오류 링크를 노출하지 않는다",async({page})=>{await page.goto("/");await expect(page.getByRole("link",{name:"Google로 로그인"})).toHaveAttribute("href","/login?next=%2F");await expect(page.locator("main").getByRole("alert")).toHaveCount(0);await expect(page.getByRole("link",{name:/기존 양식/})).toHaveCount(0);});
