# 영암군 복지 API 수집 스크립트

## 현재 상태

- 2026-10-15 실제 API 수집 성공: 합계 90건, 92회 호출.
- 두 API 모두 검색 건수와 수집 건수 일치, complete=True.
- Windows Python 3.13.15에서 테스트 17개 통과.
- 실제 결과: scripts/data/yeongam_benefits.json
- 자동 실행 예약과 시스템 연결은 별도 작업입니다.

## 작업 범위

프로젝트 루트에 이 패키지의 `scripts/` 안 파일만 **새 파일로** 추가합니다. 이름이 겹치면 기존 파일을 덮어쓰지 말고 확인하세요.
`app/`, DB, 루트 설정·의존성 파일은 변경하지 않습니다. Python 3.10 이상 표준 라이브러리만 사용합니다.
아래 JSON 구조는 팀원이 요청한 항목을 바탕으로 한 파일 교환 형식이며, 저장소 DB 스키마와의 대응은 아직 확인하지 못했습니다.

## 공식 API 및 필터

| 항목 | 복지로 지자체복지서비스 | 대한민국 공공서비스(혜택) 정보 |
|---|---|---|
| 문서 | https://www.data.go.kr/data/15108347/openapi.do | https://www.data.go.kr/data/15113968/openapi.do |
| 제공기관 | 한국사회보장정보원 | 행정안전부 |
| 기본 URL | `https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations` | `https://api.odcloud.kr/api/gov24/v3` |
| 목록 | `/LcgvWelfarelist` | `/serviceList` |
| 상세 | `/LcgvWelfaredetailed` | `/serviceDetail` |
| 지역 조건 | `sggNm=영암군`, 선택적으로 등록된 정확한 `ctpvNm` | `cond[소관기관명::LIKE]=영암군` |
| 상세 조건 | `servId=목록에서 받은 ID` | `cond[서비스ID::EQ]=목록에서 받은 ID` |
| 페이지 변수 | `pageNo`, `numOfRows` | `page`, `perPage` |
| 응답 | XML → 코드에서 JSON 변환 | `returnType=JSON` |
| 공개 포털 갱신 주기 | 실시간 표기 | 실시간 표기 |
| 공개 개발계정 기본 트래픽 | 1,000 | 10,000 |
| 인증·비용 | 활용승인된 일반 인증키, 무료 | 활용승인된 일반 인증키, 무료 |

확인일: 2026-10-15. 트래픽 숫자는 공개 기본값이며 개인별 승인 한도·초기화 시각·기관 반영 지연은 별도 확인 사항입니다.
정부 혜택 API의 공식 Swagger: https://infuser.odcloud.kr/api/stages/44436/api-docs?1684891964110

**수집 범위:** 영암군 소관 복지·혜택 정보입니다. 전국·광역 혜택과 영암군청 일반 공지사항 전체는 포함하지 않습니다.
`소관기관명` 검색은 거주자에게 적용되는 모든 혜택을 판별하는 필터가 아닙니다.
공지의 행사일·준비물·비용·운영시간 등을 이 API에서 임의로 만들어 넣지 않습니다.
기관명만으로 영암군 필터를 검증하며, 일치하지 않는 데이터가 반환되면 실패 처리합니다.

## 인증키 설정

인증키는 환경변수에서만 읽습니다. 실제 키가 담긴 `.env`, 코드, 화면, 호출 URL을 커밋하지 않습니다.
두 서비스의 키가 같으면 `DATA_GO_KR_SERVICE_KEY` 하나로 설정할 수 있습니다.
다르면 `BOKJIRO_SERVICE_KEY`, `GOV24_SERVICE_KEY`를 각각 설정합니다. 서비스별 키가 공통 키보다 우선합니다.
디코딩 키 또는 URL 인코딩된 키를 받아 한 번만 URL 인코딩합니다.

PowerShell(본인 PC, 값을 입력할 때 화면에 표시되지 않음):

```powershell
$secureKey = Read-Host '일반 인증키 입력' -AsSecureString
$env:DATA_GO_KR_SERVICE_KEY = [System.Net.NetworkCredential]::new('', $secureKey).Password
```

bash(본인 PC, 입력값은 표시되지 않음):

```bash
read -r -s -p '일반 인증키 입력: ' DATA_GO_KR_SERVICE_KEY
export DATA_GO_KR_SERVICE_KEY
```

## 처음 실행: API별 3건 시험 수집

프로젝트 루트에서 실행합니다.

```bash
python scripts/collect_yeongam_benefits.py --source both --limit 3
```

성공하면 `scripts/data/yeongam_benefits.sample.json`을 생성합니다.
`sample_limit_per_source=3`, 원본 검색 건수·수집 건수·완전 수집 여부를 함께 기록합니다.
샘플은 전체 영암 혜택 목록으로 배포하지 않습니다. 결과 0건·인증 오류·구조 오류는 성공으로 저장하지 않습니다.

## 전체 수집

```bash
python scripts/collect_yeongam_benefits.py --source both
```

성공하면 `scripts/data/yeongam_benefits.json`에 UTF-8 JSON을 저장합니다.
선택 소스의 목록·상세를 모두 성공한 뒤 임시 파일을 원자적으로 교체합니다. 실패하면 기존 성공 파일을 유지하고 종료 코드 2를 반환합니다.
한 API만 받으려면 `--source bokjiro` 또는 `--source gov24`와 **다른 출력 파일명**을 사용하세요.

```bash
python scripts/collect_yeongam_benefits.py --source bokjiro --output scripts/data/yeongam_bokjiro.json
python scripts/collect_yeongam_benefits.py --source gov24 --output scripts/data/yeongam_gov24.json
```

시도명이 필요하면 API에 실제 등록된 시도명을 `--province`로 지정하세요. 코드에 역사적 시도명을 고정하지 않았습니다.
같은 ID가 페이지 사이에서 반복되거나 총 건수가 바뀌면 재수집하도록 중단합니다.
두 소스에서 같은 사업을 찾더라도 제목만으로 합치지 않습니다. 식별 기준은 `source + external_id`입니다.
개별 행의 누락 필드는 `null`로 두고 `missing_fields`에 기록합니다.

## JSON 필드 대응

| 저장 필드 | 복지로 | 정부 혜택 |
|---|---|---|
| `external_id` | `servId` | `서비스ID` |
| `title` | `servNm` | `서비스명` |
| `content` | `alwServCn` / `servDgst` | `지원내용` / `서비스목적` |
| `eligibility_summary` | `sprtTrgtCn` | `지원대상` |
| `selection_criteria` | `slctCritCn` | `선정기준` |
| `application_period_text` | 명세에 독립 접수기간 없음 → null | `신청기한` 원문 |
| `application_start_date`, `application_end_date` | null | 명확한 두 날짜 범위만 분리. 상시·예산소진·단축 날짜·복수 기간은 null |
| `application_method` | `aplyMtdCn` / `aplyMtdNm` | `신청방법` |
| `responsible_agency` | `ctpvNm` + `sggNm` | `소관기관명` |
| `responsible_department` | `bizChrDeptNm` | 목록의 `부서명` |
| `contact` | `inqplCtadrList` | `문의처` / 목록의 `전화문의` |
| `application_place` | null(원문에만 있을 수 있음) | `접수기관명` / 목록의 `접수기관` |
| `required_documents` | null. 서식 목록은 `raw.detail.basfrmList`로 보존 | `구비서류` |
| `source_updated_at` | `lastModYmd` 원표기 | `수정일시` 원표기 |
| `source_url` | 목록의 `servDtlLink` | 목록의 `상세조회URL` |
| `program_start_date`, `program_end_date` | `enfcBgngYmd`, `enfcEndYmd` | null |
| `collected_at` | 우리 수집 시각(UTC, 원본 갱신일과 구분) | 동일 |
| `raw` | 목록·상세 전체 응답 행 | 동일 |

**시행기간은 신청기간이 아닙니다.** `enfcBgngYmd`, `enfcEndYmd`를 접수 시작·종료일로 채우지 않습니다.
`source_updated_at`은 제공기관의 원표기를 보존하므로 형식 통일은 시스템 연결 시 별도로 정해야 합니다.
지원조건 텍스트는 원문을 보존하며 개인별 수급 가능 여부를 확정하지 않습니다.

## 갱신 방식

초기 제안은 하루 1회 수집 후 저장 파일 이용입니다. 제공기관의 '실시간' 표기는 일정 분 이내 반영 보장이 아닙니다.
매번 선택한 지역의 목록과 상세를 다시 받습니다. 호출 수는 대략 목록 페이지 수 + 상세 서비스 수이며 재시도도 한도에 포함합니다.
`--max-requests` 기본 800은 **이번 실행의 안전 상한**으로, 계정의 당일 남은 한도를 조회하거나 보장하는 값이 아닙니다.
예산을 넘으면 저장하지 않습니다. 같은 날의 다른 호출량을 고려해 상한을 설정하세요.

자동 실행은 아직 설치하지 않았습니다. 팀원이 배포 환경의 스케줄러에서 실행하도록 연결해야 합니다.
스케줄러 환경에 키를 설정하고 매일 실행할 명령:

```bash
python /프로젝트절대경로/scripts/collect_yeongam_benefits.py --source both
```

같은 출력 파일을 쓰는 작업은 하나만 실행하세요. 병렬 실행 예약은 하지 않습니다.
로컬 테스트(실제 API 호출 없음):

```bash
python -m unittest discover -s scripts -p 'test_welfare_collector.py' -v
```

## Git 전달

저장소의 `AGENTS.md` 등 작업 지침과 `scripts/` 기존 파일을 먼저 확인한 뒤 적용해야 합니다.
실제 수집이 성공하고 결과를 검토한 다음 `feature/data`에서 **아래 파일만** 추가합니다.
기존 브랜치는 새로 만들거나 덮어쓰지 말고, 원격 상태를 확인해 체크아웃하세요.

```bash
git status --short
git add scripts/collect_yeongam_benefits.py scripts/README_welfare_api.md scripts/test_welfare_collector.py scripts/data/yeongam_benefits.json
git diff --cached --stat
git diff --cached --check
git commit -m "Add Yeongam welfare API collectors and JSON snapshot"
git push origin feature/data
```

실제 키나 테스트용 가상 데이터를 실제 수집 결과로 커밋하지 않습니다. `app/`·DB 파일이 스테이징됐으면 커밋하지 말고 범위를 확인하세요.
원격 반영은 위 Git 전달 절차로 진행합니다.
