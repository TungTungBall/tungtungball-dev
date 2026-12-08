# 맨몸 운동 MediaPipe 관절 데이터

기존 v1 자료는 공개 운동 영상 58개 구간에서 추출한 14종, 13,778개 샘플 프레임을 담았다. 영상별 운동 ID, 원본, 라이선스와 SHA-256은 `*-clips.json`에 있고, 재생할 관절 좌표는 `*-landmarks.json.gz`에 있다. 원본 영상은 저장소에 포함하지 않는다.

| 운동 | 데이터 ID | 클립 | 샘플 프레임 |
| --- | --- | ---: | ---: |
| 푸시업 | `push_up` | 20 | 4,696 |
| 맨몸 스쿼트 | `squat` | 25 | 7,286 |
| 리버스 런지 | `lunge` | 2 | 470 |
| 버피 | `burpee` | 1 | 181 |
| 점핑잭 | `jumping_jack` | 1 | 46 |
| 크런치 | `crunch` | 1 | 198 |
| 윗몸일으키기 | `sit_up` | 1 | 147 |
| 턱 점프 | `tuck_jump` | 1 | 54 |
| 파워 점프 | `power_jump` | 1 | 152 |
| 교대 스플릿 스쿼트 점프 | `split_squat_jump` | 1 | 75 |
| 마운틴 클라이머 | `mountain_climber` | 1 | 210 |
| 플랭크 | `plank` | 1 | 24 |
| 사이드 플랭크 | `side_plank` | 1 | 41 |
| 베어 크롤 | `bear_crawl` | 1 | 198 |

## 출처와 라이선스

- `mendeley-*`는 Duddela Sai Prashanth, Priya Kamath, Rakshith Bhandary, S Ashlesh Pai, Pratham PN, Advith P, Abhishek Mashetty의 *A Multi-View Raw Video Dataset of Seven Fitness Exercises with Good/Bad Form Labels* v3에서 푸시업·스쿼트 영상을 골라 관절 좌표로 변환한 것이다. [원본 데이터셋](https://data.mendeley.com/datasets/kgbb3yn47p/3), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- `demo-*`는 Wikimedia Commons, 미국 CDC, 미 육군, 미 해병대의 시범 영상을 운동 구간별로 잘라 관절 좌표를 추출한 것이다. 클립별 저자, 원본 링크, 라이선스는 [시범 영상 목록](demo-clips.json)에 있다. 변환된 Taco fleur의 버피·점핑잭 클립에도 CC BY-SA 4.0을 적용한다. [버피 원본](https://commons.wikimedia.org/wiki/File:Burpee.webm), [점핑잭 원본](https://commons.wikimedia.org/wiki/File:Jumping_jacks_and_burpees.webm), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), [DVIDS 저작권 안내](https://www.dvidshub.net/about/copyright).

> The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement.

Mendeley 표본은 참가자 8명의 측면 `good/bad`와 대각선 `good` 영상이다. 영상 내용이 같으면서 참가자나 자세 라벨이 다른 두 쌍은 모두 제외했다. 참가자가 겹치지 않도록 `calibration` 21개와 `holdout` 23개로 나눴다. `source_form`은 원 저자의 클립 단위 라벨이다. 시범 영상은 `reference`로 표기했으며, 푸시업·스쿼트 외 종목은 운동당 1~2개다.

## 데이터 형식

앱과 동일한 Pose Landmarker Lite 모델로 1명을 추적했다. 긴 변을 최대 720px로 줄이고, 원본 프레임의 순서를 유지하면서 초당 15개를 목표로 샘플링했다. `version: 1` 파일의 `clips`는 클립 ID와 `frames`를 포함한다. 프레임은 `[timestamp_ms, points]`이며 시각은 클립 시작 기준이다.

- 좌표 순서는 MediaPipe 인덱스 11(왼 어깨)부터 32(오른발 끝)까지다. 각 좌표는 `[worldX, worldY, worldZ, visibility, inFrame]`이다. 월드 좌표와 신뢰도는 소수점 4자리까지 저장한다. `inFrame`은 정규화한 가로·세로 위치가 모두 이미지 안이면 `1`이다.
- 자세를 놓친 프레임은 `[]`로 기록한다. 이 경우도 타임스탬프를 남긴다. 13,778개 샘플 중 관절 좌표가 있는 프레임은 13,254개다.

## 판정 재생

`repetition-checks.json`에 원본 영상을 보고 센 완전한 왕복 횟수와 검사 구간을 기록했다. 프로젝트의 `RepetitionCounter`로 측면 스쿼트 5개 구간에서 합계 18회를 재현했고, 플랭크 구간에서 스쿼트 0회를 확인했다. 이 구간은 고정된 규칙의 회귀 검사에 쓰인다. 촬영 환경별 정확도나 자세 품질은 이 검사에서 측정하지 않는다.

`healthmith-frontend`에서 실행한다.

```sh
pnpm exec vitest run tests/unit/pose-dataset.test.ts
POSE_REPETITION_RULES="$(cat datasets/pose/demo-rules.json)" pnpm dev
```

두 번째 명령은 기존 로컬 앱 설정을 이용해 측면 스쿼트 관절 규칙과 기존 푸시업 화면 움직임 판정을 사용한다. 시작할 루틴의 모든 운동에 등록된 판정 규칙이 필요하다. 런지, 플랭크 등은 이 데이터에서 시범 좌표로 제공한다. 지원 운동을 결정하는 DB 시드는 기존 방식으로 관리한다.

## 좌표 다시 생성하기

원본을 저장소 밖에 준비한다. `demo-clips.json`의 `source.download`에서 받은 파일은 각 항목의 `file` 이름으로 저장한다. Mendeley의 `Dataset Exercise-wise.zip`에서는 `mendeley-clips.json`의 `file` 경로에 해당하는 영상만 꺼내 같은 디렉터리에 파일명으로 저장한다. 추출기는 모든 입력 파일과 모델의 SHA-256을 확인한다.

```sh
pnpm prepare:pose
python3 -m venv /tmp/healthmith-pose-venv
/tmp/healthmith-pose-venv/bin/python -m pip install 'mediapipe==1.2.2' 'opencv-contrib-python==5.0.0.93'

# 마지막 인자는 생성할 파일의 경로다.
/tmp/healthmith-pose-venv/bin/python scripts/extract-pose-dataset.py \
  datasets/pose/mendeley-clips.json /path/to/videos /tmp/mendeley-landmarks.json.gz
/tmp/healthmith-pose-venv/bin/python scripts/extract-pose-dataset.py \
  datasets/pose/demo-clips.json /path/to/videos /tmp/demo-landmarks.json.gz
```

## 부위별 정면 운동 자료 (2026-12-08 추가)

기존 v1과 구분해 두 형식을 추가했다. 출처별 좌표계가 달라 같은 MediaPipe 데이터라고 취급하면 안 된다.

| 파일 | 표본과 용도 | 판정 결과 |
| --- | --- | --- |
| ulred-clips.json / ulred-landmarks.json.gz | 5명 × 3종 × 1회·3회 프로토콜 = 30개 광학 모션 캡처 기록 | 정면 동작 좌표로 재생해 완전 복귀 80회 일치 |
| neck-clips.json / neck-landmarks.json.gz | 실제 정면 영상 3개에서 Pose Landmarker Lite 추출 | 좌우 기울이기 2회, 비지원 목 돌리기·손으로 머리 누르기 0회 |

### UL-RED: 코어·어깨·가슴

Nikhil Reji, Paolo Paoletti, Sebastiano Fichera, Kristiaan D’Aout (2024), *University of Liverpool Rehabilitation Exercise Dataset*. [원본/다운로드](https://datacat.liverpool.ac.uk/2729/), [DOI](https://doi.org/10.17638/datacat.liverpool.ac.uk/2729), [논문과 동작 프로토콜](https://www.nature.com/articles/s41597-025-05099-1), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

`marker/clean`의 ArmRaise, FrontalChestPress, SidewaysBend를 사용했다. 250Hz 원본을 최대 약 30Hz로 줄이고 Y축을 뒤집었다. SidewaysBend의 프로토콜 1회는 왼쪽과 오른쪽 각각 복귀하므로 제품 횟수로 2회다. S01~S04는 기준 조정 자료, S05의 6개 기록은 조정이 끝난 뒤 처음 검사한 holdout이다. 중간에 확인하고 기준 조정에 사용한 참가자를 holdout으로 남기지 않았다.

형식 `version: "ulred-world-1"`: `clips[].frames`는 `[timestamp_ms, points]`, points는 MediaPipe 해부학 번호를 키로 한 `[x,y,z]` 미터 좌표 또는 null이다. 좌표 번호를 맞춘 것이며 MediaPipe 검출 결과가 아니다. 원본에 confidence와 in-frame 라벨이 없어 테스트 어댑터에서만 visibility=1, in_frame=true로 둔다. 원본 clean 자료의 보간 가능성도 있으므로 실제 카메라 추적 성공률을 이 결과로 주장할 수 없다.

### Pexels: 목

저자·출처·다운로드 주소·해시·판정 구간은 `neck-clips.json`에 있다. KATRIN BOLOVTSOVA의 정면 좌우 기울이기 영상은 양성 표본이고, Maksim Goncharenok 및 Kampus Production의 목 돌리기는 비지원 동작 표본이다. [Pexels License](https://www.pexels.com/license/)에 따라 변환한 좌표만 포함하며 원본 영상은 재배포하지 않는다. 인물이나 저자가 서비스를 보증한다는 뜻이 아니다.

형식 `version: 2`, `first_landmark: 0`: 각 프레임은 `[timestamp_ms, worldPoints, normalizedPoints]`다. 각 좌표는 `[x,y,z,visibility,inFrame]`, 배열 순서는 0~32, 누락 시 두 배열 모두 빈 배열이다. 클립의 `aspect`로 영상 x축을 보정해 목 기울기를 판정한다. 모델 SHA-256은 제품 Pose Landmarker Lite와 같고, 초당 15프레임·긴 변 최대 720px로 추출했다.

세 영상 모두 기준 조정 중 확인했다. **목의 양성 표본은 한 명이고 독립 holdout과 실시간 웹캠 검증은 없다.** 고개를 원형으로 돌리기, 손으로 머리를 누르기, 손이 잘린 클로즈업은 지원하지 않는다.

### 재생·재생성

```sh
pnpm exec vitest run tests/unit/frontal-dataset.test.ts
# S01~S05 ZIP에서 manifest의 member 경로를 유지해 저장한 디렉터리
python3 scripts/import-ulred.py /path/to/ulred
# 위의 venv에 같은 패키지 버전을 설치하고 원본 영상 세 개를 manifest의 file 이름으로 저장
pnpm prepare:pose
/tmp/healthmith-pose-venv/bin/python scripts/extract-frontal-video.py /path/to/videos
```

UL-RED 추출기는 입력 해시를 manifest에 기록한다. 목 추출기는 기록된 영상·모델 해시와 일치하는지 먼저 검사한다. 생성한 파일과 manifest는 함께 갱신한다. 합성 좌표인 `tests/fixtures/frontal-poses.ts`는 경계 조건과 화면·DB 연결 검사 전용이며 실제 운동 정확도 자료에 포함하지 않는다.
