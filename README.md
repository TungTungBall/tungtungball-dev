# 헬스미스 실행 저장소

운동 조건에 맞는 루틴을 추천받고 카메라로 수행한 뒤, 설문·기록을 다음 운동에 반영하는 서비스입니다.

Google 로그인 → 사전조사 저장 → 생성·서버 검증 → 운동 확인 → 카메라 운동 → 선택 설문 → 기록·다음 추천으로 이어집니다. 팔·다리·코어·어깨·가슴·목 운동을 제공합니다. 실제 사람 카메라 정확도와 운영 연결은 자동 검사와 별도로 확인합니다.

- 배포 URL: 미등록 — 로컬 실행 기준
- 데모 계정: Google OAuth 테스트 사용자 등록 필요. 비밀번호 공개 없음
- 최종 PPT·시연 영상: 팀 제작 중 — 링크 자리
![모바일 운동 완료 화면 — 격리 E2E 테스트 데이터](docs/assets/cycle-complete.png)

실제 제품 화면을 격리 E2E에서 캡처했습니다. 테스트 계정·합성 관절·테스트 생성 응답을 사용한 화면입니다.
- [발표 준비표](https://github.com/TungTungBall/tungtungball/blob/main/docs/demo/final-readiness.md)

<details>
<summary>설치·실행·검사</summary>

Node 24.20.0·pnpm 11.25.0·JDK 21을 사용합니다. healthmith-frontend에서 pnpm install --frozen-lockfile 후 pnpm dev, healthmith-backend에서 ./gradlew bootRun을 실행합니다. 환경 설정·DB 적용·worker와 격리 E2E는 [RUNBOOK](https://github.com/TungTungBall/tungtungball/blob/main/docs/RUNBOOK.md)을 따릅니다. Docker와 Chromium이 필요한 검사도 있습니다.

</details>

| 문서 | 내용 |
| --- | --- |
| [제품·요구사항](https://github.com/TungTungBall/tungtungball) | 정식 문서 저장소 |
| [프론트 실행](healthmith-frontend/README.md) | 버전·설치·검사 |
| [백엔드 실행](healthmith-backend/README.md) | 서버·health 검사 |
| [사이클 API](docs/service-cycle-api.md) | v2 입력·명령·저장·worker |
| [부위별 운동](docs/body-part-exercises.md) | 운동·판정기·데이터 근거와 한계 |
| [검증 결과](https://github.com/TungTungBall/tungtungball/blob/main/docs/performance/verification.md) | 실제 실행과 미실행 구분 |
