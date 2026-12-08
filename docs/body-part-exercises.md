# 부위별 운동 4종 추가 기록

2026-12-08. `main`의 `365a363`에서 `codex/body-part-exercises`를 만들었다. 아래 내용은 이 브랜치의 구현·검증 기록이다. 팀 전체의 실행 확인이나 새 요구사항 합의로 기록한 것은 아니다.

## 추가한 운동과 연결

| 선택 부위 | 운동 | catalog ID | family / variant | 판정기 ID |
| --- | --- | --- | --- | --- |
| 팔 | 기존 무릎·정자세 푸시업 | push_up_knee / push_up_standard | push_up / knee·standard | frontal-pushup |
| 다리 | 기존 맨몸 스쿼트 | squat_bodyweight | squat / squat | squat-knee-hip |
| 코어 | 서서 옆구리 굽히기 | standing_side_bend | side_bend / side_bend | frontal-side-bend |
| 어깨 | 양팔 옆으로 올리기 | standing_arm_raise | arm_raise / arm_raise | frontal-arm-raise |
| 가슴 | 맨몸 가슴 모으기 | standing_chest_fly | chest_fly / chest_fly | frontal-chest-fly |
| 목 | 앉아서 고개 기울이기 | seated_neck_tilt | neck_tilt / neck_tilt | frontal-neck-tilt |

새 운동은 모두 정면에서 한 명을 추적한다. 가슴 모으기는 덤벨 없는 가동성 동작이며 고강도 가슴 근력 운동을 대신한다고 설명하지 않는다. 목은 좌우 회전이나 원 그리기가 아닌 좌우 기울이기다. 코어와 목은 한쪽으로 움직인 뒤 가운데 복귀가 1회이며 좌우를 번갈아 센다.

홈의 부위 선택 → 서버 계획 → 생성 worker → 준비 화면 → 운동별 카메라 판정 → 횟수 저장 → 종료·설문·기록의 기존 경로에 연결했다. 한 번에 여섯 운동을 묶는 서킷은 아니고, 선택하거나 추천받은 한 운동을 기존처럼 5단계 진행한다. 검정·빨강과 원티드 폰트는 유지한다.

## 서버와 데이터베이스

변경 SQL은 `supabase/migrations/20261208000000_add_body_part_exercises.sql`이다. private.cycle_catalog에 4개 행을 추가하고 cycle_family_plan, cycle_plan, cycle_command, generation_worker를 교체한다. 기존 운동·사용자 기록과 토벌 객체는 삭제하거나 변환하지 않는다.

- 새 프론트는 `catalog_version: body-parts-v1`을 보낸다. 새 부위를 직접 지정할 때 이 값이 없으면 400이다. 구버전 프론트의 recommended 요청에는 새 판정기를 돌려주지 않는다.
- 새 부위를 우선 부위로 저장한 경우 recommended는 해당 목록 안에서 지난 운동 다음 부위부터 고른다. 제한 조건에 걸린 후보는 제외한다. 팔·다리만 선택했거나 우선 부위가 비어 있으면 기존 푸시업·스쿼트 교대를 유지한다.
- 새 코어·어깨·가슴 운동의 초기 기준은 초보 5회, 나머지 8회다. 목은 3회이며 상한 5회다. 다른 운동의 상한은 15회다. 목표·당일 강도·동일 운동의 지난 설문에 따라 이 범위 안에서 조정하므로 실제 제시 횟수는 초기 기준과 다를 수 있다.
- 휴식은 기존 정책을 유지한다. 상한 30분은 **단계 사이 한 번의 휴식이 시작한 시점부터**의 한도이며 세션 합계가 아니다.
- 새 운동의 loaded_parts에 해당하는 불편함은 mild부터 제외한다. 양측을 함께 사용하는 동작이므로 좌·우 어느 쪽이든 적용한다. 코어: 목·허리·고관절, 어깨: 목·어깨·팔꿈치, 가슴: 목·어깨·팔꿈치·손목, 목: 목·어깨다. 기존 푸시업·스쿼트 제한 정책은 유지한다.
- 다른 운동의 기록으로 난이도를 올리지 않는다. 같은 family의 가장 최근 기록만 참조한다. LLM은 서버가 고른 운동 ID·횟수·5단계를 바꿀 수 없다. 설명도 기존 검토된 ID 세 가지 중 선택하고 서버 문장으로 치환한다.

이 초기 횟수·제한 목록은 보수적인 제품 정책이다. 공개 운동 데이터에 움직임이 존재한다는 이유로 치료 효과나 부상자의 운동 적합성이 검증된 것으로 보지 않는다.

## 실제 제품 판정

`PoseCamera`가 plan.counter를 읽어 판정기를 고른다. 새 4종은 `FrontalExerciseCounter`, 버전 `frontal-body-parts-1-candidate`를 쓴다. 푸시업은 기존 `frontal-shoulder-1-candidate`, 스쿼트는 기존 `squat-knee-hip-2-candidate`다. 알 수 없는 ID를 푸시업으로 세던 경로를 막았다.

| 동작 | 시작 위치 | 도착 위치 / 추가 조건 |
| --- | --- | --- |
| 옆구리 굽히기 | 몸통 기울기 7도 미만 | 15도 초과, 65도 이내, 좌우 교대 |
| 양팔 올리기 | 양손 중 낮은 손이 어깨보다 어깨 폭의 0.5배 이상 아래 | 양손이 어깨 폭의 0.85배 이상 위, 양팔꿈치도 0.25배 이상 위 |
| 가슴 모으기 | 양손 간 거리 / 어깨 폭 > 2.6 | 같은 비율 < 1.1, 손은 어깨높이 부근, 양팔을 함께 움직임 |
| 고개 기울이기 | 어깨 대비 귀 선 기울기 5도 미만 | 12도 초과, 45도 이내, 좌우 교대, 양손은 어깨 아래 |

몸통·팔은 world 좌표를 사용한다. 목은 world 얼굴 좌표의 기울기 축소를 실제 영상에서 확인해 화면 가로세로 비율을 보정한 normalized 좌표로 계산한다. 필요한 관절의 confidence 0.5 이상·화면 안 위치·정면 조건을 먼저 확인한다. 시작 → 동작 → 시작 순서와 연속 2프레임을 확인하고, 동작 도달 후 복귀까지 350ms~10초 범위에서 1회를 인정한다.

추적 누락은 `판정 불가`다. 서버에 저장한 횟수·단계는 유지한다. 300ms 넘는 누락 후에는 진행 중이던 미완성 동작을 버리고 시작 자세부터 다시 확인한다. 휴식·일시정지·화면 숨김 동안 추가 횟수를 보내지 않는다. 영상은 브라우저 안에서 처리하고 DB에는 운동 계획·횟수·상태를 저장한다.

## 수집 자료와 한계

자세한 출처·라이선스·좌표 형식·재생성 명령은 [데이터 설명](../healthmith-frontend/datasets/pose/README.md#부위별-정면-운동-자료-2026-12-08-추가)에 있다. 원본 영상과 임시 다운로드 파일은 저장소에 포함하지 않는다. 좌표 자료는 테스트 파일로 보관하고, 서비스 DB에는 운동 목록과 정책만 넣는다.

- 코어·어깨·가슴: [Liverpool UL-RED](https://datacat.liverpool.ac.uk/2729/), CC BY 4.0. 5명·30개 광학 모션 캡처 기록, 총 80회 완전 복귀가 프로토콜과 일치했다. 4명은 기준 조정, 마지막 1명의 6개 기록은 기준 조정 후 처음 검사했다. MediaPipe 영상 검출률이나 웹캠 정확도 검사가 아니다.
- 목: [Pexels의 정면 목 운동](https://www.pexels.com/video/a-woman-sitting-on-the-floor-doing-head-and-neck-exercises-4053224/) 등 3개 실제 영상에서 제품과 같은 Lite 모델로 좌표를 추출했다. 양성 영상의 2회만 세고, 비지원 목 돌리기·손으로 머리 누르기는 세지 않았다. 양성 참가자는 한 명이고 세 자료 모두 기준 조정에 사용했다. 독립 양성 holdout은 없다.
- 합성 좌표는 경계 조건·오작동·화면과 DB 연결 검사에만 썼다. 실제 사용자의 인식 성공 사례로 계산하지 않는다.

## 실행한 검사

환경: macOS, Node 24.20.0, pnpm 11.25.0, JDK 21, Docker의 PostgreSQL Testcontainers. 환경 파일의 비밀값을 읽거나 테스트에 쓰지 않았다.

| 실행 위치·명령 | 결과 |
| --- | --- |
| frontend: pnpm install --frozen-lockfile | 고정 lockfile 설치 성공 |
| frontend: pnpm lint | 오류·경고 없음 |
| frontend: pnpm typecheck | 통과 |
| frontend: pnpm test:unit | 20개 파일, 244개 검사 통과 |
| frontend: pnpm build | 재실행 성공. 아래 기존 의존성 경고 참고 |
| frontend: pnpm exec playwright test | 기본 화면·모바일 검사 26개 통과 |
| frontend: pnpm exec playwright test --config=playwright.workout.config.ts | 실제 로컬 PostgreSQL·백엔드 연결 검사 22개 통과 |
| backend: ./gradlew test bootJar | 362개 검사, 실패·오류·건너뜀 0개. bootJar 성공 |

새 운동 4종은 모바일·데스크톱 각각에서 선택, 서버 생성, 테스트 worker 결과 확정, 운동 시작, 올바른 판정기 호출, 1회 DB 저장, 추적 누락 시 값 유지, 기록 재조회를 검사했다. 카메라 프레임은 합성 관절을 주입했고 worker는 테스트 응답을 사용했다. 실제 Gemini 호출·실제 Google 동의·실시간 웹캠 운동을 통과했다고 기록하지 않는다. 기존 전체 운동 완료·설문·다음 계획 검사도 함께 통과했다.

빌드 첫 시도는 설치된 Next.js 16.4.3의 SecurityFatalError 보안 권고로 종료됐다. 코드 컴파일·타입 확인은 끝난 상태였고 같은 명령 재실행은 성공했다. 의존성 버전이나 경고 로직을 임의로 바꾸지 않았다. 재실행 성공으로 보안 경고가 해결된 것은 아니며 배포 전에 별도 업그레이드 검토가 필요하다.

## 적용 상태와 남은 확인

- 로컬 격리 DB: 새 migration 적용과 저장·재조회 검증 완료.
- 공유 Supabase: **미적용**. 개인 Chrome의 SQL 편집기 사용이 다른 탭 조작과 충돌해 창이 준비됐다는 응답을 기다리는 상태다. 이번 작업에서 공유 DB에 실행한 SQL은 없다.
- Supabase에 적용할 때는 현재 함수 4개와 cycle_catalog를 먼저 백업하고, main의 기준 정의와 비교한다. 팀원이 DB에만 수정한 코드가 있으면 합친 뒤 새 SQL만 트랜잭션으로 적용한다. 이전 migration 전체를 다시 실행하지 않는다.
- DB를 먼저 적용한 뒤 새 프론트를 배포한다. 구버전 프론트 보호는 추가했지만 새 프론트를 구버전 DB에 먼저 연결하면 catalog_version 요청이 거절된다.
- 실제 웹캠에서 코어·어깨·가슴·목 각각 여러 사람·거리·조명으로 검증해야 한다. 특히 목은 독립 양성 영상이 더 필요하다. 현재 데이터 결과를 인식률 100%나 의료적 안전성으로 표현하지 않는다.
- GitHub push·PR·공유 배포는 이 기록 작성 시점에 하지 않았다.
