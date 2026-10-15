# 영암 복지 지원조건 8개 필드 구조화

## 적용 결과와 범위

- 입력: 실제 수집한 `scripts/data/yeongam_benefits.json`, 90건(복지로 13, 정부 혜택 정보 77).
- 지원대상 `eligibility_summary`와 선정기준 `selection_criteria`를 근거로 8개 조건 객체를 **각 레코드 최상위에 추가**했습니다.
- 원문, raw 응답, 식별자, 제목, 출처, 날짜, 수집 메타데이터와 레코드 순서를 보존했습니다. 원본 파일은 덮어쓰지 않습니다.
- 원문과 일치하는 추출·보정 규칙: 90건. 추가 확인 사항이 있는 항목: 81건.
- 81건은 변환 실패 건수가 아닙니다. 대안 대상군, 우선순위, 신청자 외의 나이/거주 조건, 작목·근로·의학적 요건 등 8개 필드만으로 완결되지 않는 조건의 검토 표시입니다.
- `complete=true`는 이전 API 목록 수집 상태입니다. 구조화 완료도나 개인 수급 가능을 보증하는 값으로 사용하지 않습니다.
- 제공기관의 현재 정책이나 신청 자격을 외부 확인한 결과가 아니라 **첨부한 수집 시점 원문에서의 조건 추출 결과**입니다.
- 전달 대상 브랜치는 `feature/data`이며 통합 브랜치 머지는 팀원이 진행합니다.

## 넣을 파일

모든 파일은 프로젝트 `scripts/` 내부에만 추가합니다. `app/`, DB, 기존 수집 코드·원본 JSON은 변경하지 않습니다.

| 파일 | 역할 |
|---|---|
| `scripts/structure_welfare_eligibility.py` | 원문에 8개 조건을 추가하는 실행 코드 |
| `scripts/welfare_eligibility_rules.json` | 원문 SHA-256에 연결된 90건의 추출·보정값, 대상 분기, 근거 |
| `scripts/test_welfare_eligibility.py` | 원문 보존·숫자/대상 구분 등 회귀검증 30개 |
| `scripts/README_eligibility.md` | 본 설명 |
| `scripts/data/yeongam_benefits.structured.json` | **시스템 연결에 사용할 구조화 결과 90건** |
| `scripts/data/yeongam_benefits.eligibility_review.json` | 원문·8개 조건·근거·대상 분기·검토 사유를 함께 보는 90건 검토표 |
| `scripts/data/yeongam_benefits.eligibility_review.md` | 주요 결과와 90건별 요약을 사람이 보는 표 |

이 작업은 원본 JSON의 기존 텍스트 필드를 숫자/객체로 교체하지 않습니다.
연결 담당자는 새 `.structured.json`에서 최상위 8개 필드와 `eligibility_extraction` 메타데이터를 읽어야 합니다.

## 실행: 추가 API 호출·인증키 불필요

Python 3.10 이상 표준 라이브러리만 사용합니다. 프로젝트 루트 PowerShell에서 실행:

```powershell
python .\scripts\structure_welfare_eligibility.py
```

기본 입력은 기존 90건 JSON, 출력은 위의 `.structured.json`, `.eligibility_review.json`입니다.
마크다운 검토표는 이번 검토 산출물이며, 실행 스크립트가 자동 갱신하는 출력은 JSON 2개입니다.
다른 입력 경로는 `--input`, 출력은 `--output`, `--review-output`으로 지정할 수 있습니다.
출력은 해당 `scripts` 내부의 `.json` 경로만 허용하고 원본·규칙 파일을 덮어쓰는 경로는 거부합니다.
두 JSON 출력은 먼저 검증한 뒤 각각 임시 파일을 사용해 교체합니다.

```powershell
python -m unittest discover -s scripts -p "test_welfare_eligibility.py" -v
```

본 작업 환경에서 30개 테스트가 통과했습니다. 현재 PC에서도 실행하여 검증하세요.
테스트는 외부 API나 DB를 호출하지 않습니다. 전달 결과에서 원문을 복원해 실행할 수 있으며, 원본 JSON이 있으면 원본을 우선 사용합니다.

## 요청한 8개 객체의 계약

8개 객체 이름과 하위 키는 팀원 요청을 유지했습니다. `type`, `basis`, `level`의 구체 타입/열거값은 요청에 정해져 있지 않아 아래처럼 정의했습니다.
연결 담당자는 이 타입을 확인한 뒤 연동해야 합니다.

| 객체 | 값 형식과 해석 |
|---|---|
| `age` | `min`, `max`: 정수 세 단위, 양 끝 포함. 미기재/공통 범위 불명확이면 null |
| `residency` | `region`: 문자열/null. `min_years`: 숫자/null. 6개월=0.5년, 1개월=1/12년 |
| `household` | `type`: 아래 정규화 코드/null. `size_min`, `size_max`: 전체 가구원 수의 정수/null |
| `income` | `basis`: 기준 이름/null. `level`: **숫자·연산자·단위 객체 또는 null** |
| `housing` | `condition`: `무주택`, `민간 월세주택 거주` 등 문자열/null |
| `farming` | `required`: 명시적 농업 종사 필수=true, 명시적 비농업 조건=false, 불명/미언급=null |
| `special_protection` | `categories`: 문자열 배열. 둘 이상은 원칙적으로 **그중 하나(any_of)**. 복합 관계는 메타데이터와 원문 확인 |
| `existing_support_exclusion` | `text`: 다른 지원/유사서비스 관련 제외 원문 문자열/null. 품목 단위 제외도 포함되므로 적용 주체·범위 확인 |

소득 예시(중위소득 120% 이하):

```json
{
  "income": {
    "basis": "기준중위소득",
    "level": {"operator": "lte", "value": 120, "unit": "percent"}
  }
}
```

연소득 8,500만원 이하라면 `basis="부부합산 연소득"`, `value=85000000`, `unit="KRW/year"`입니다.
`lte/lt/gte/gt/eq`는 각각 이하/미만/이상/초과/같음입니다.
건강보험 최저보험료처럼 숫자가 없는 기준은 `eq_reference`와 원문 `reference`를 함께 보존합니다. 임의의 원화 금액을 넣지 않습니다.
원문이 이내/미만처럼 모호하거나 대상별 한도가 다르면 공통 `level=null`로 두고 분기에 저장합니다.

가구 코드:

| 코드 | 뜻 |
|---|---|
| `single_person` | 1인가구 |
| `newlywed` | 신혼부부 |
| `multi_child` | 다자녀가구 |
| `multicultural` | 다문화가족 |
| `single_parent` | 한부모가족 |
| `foster` | 가정위탁아동 관련 대상 |
| `elderly_head` | 노인이 세대주인 세대 |
| `disabled_head` | 장애인이 세대주인 세대 |
| `newly_moved` | 전입세대 |
| `return_to_farming` | 귀농 세대 |
| `newborn_or_adopted_child` | 출생/입양 가구 |
| `childcare_service_user` | 아이돌봄 서비스 이용가정 |
| `young_adult` | 청년 분기 |

`type`은 심사 완료된 가구 정보가 아니라 원문 대상의 분류입니다. `foster`, `young_adult` 등은 대상 구분용 확장 코드입니다.
여러 대상에 공통으로 요구되지 않는 유형은 최상위에서 null로 두고 분기별 값을 기록합니다.

## 잘못된 자동 판정을 막기 위한 사용법

1. **null 또는 빈 categories는 무조건 지원 가능/조건 없음이 아닙니다.** 원문에 없거나, 공통 조건이 아니거나, 해석을 확정하지 못한 값입니다.
2. `eligibility_extraction.review_required`가 true이면 `review_reasons`와 원문을 확인해야 합니다.
3. `eligibility_extraction.alternatives`는 대상별 조건 분기입니다. 일반 대안 분기는 OR이며, 각 분기의 조건은 AND입니다. 공통 최상위 조건과 함께 평가합니다.
4. 단, `context.alternative_kind=support_rate_tiers`는 대상의 OR가 아니라 **지원비율 구간**이고, `non_exhaustive_example`은 일부 예시입니다. 둘을 전체 모집 자격 판정으로 사용하지 않습니다.
5. `context.field_scopes`는 조건이 신청자, 사망자, 부모, 근로자, 세대주 중 누구에게 적용되는지 표시합니다. 모든 조건을 현재 사용자 본인에게 적용하면 안 됩니다.
6. 원문에만 있는 근로·전업·작목·인증·진단·신청기한·주택가격 등도 최종 판정 시 필요합니다. 8개 필드로는 모든 원문을 완전히 표현할 수 없습니다.

주요 대조 결과:

- 청년 자격증: 19~49세, 영암 1년. 미취업·미창업은 추가 확인.
- 청년 월세: 19~49세, 1인가구, 민간 월세주택.
- 전입지원금: 영암 6개월=0.5년. 타시군구 1년을 영암 기간에 넣지 않음.
- 귀농정착금: 65세 이하, 인정 세대원 2인 이상. 전입 전 1년/전입 후2년 이내는 구분.
- 우리집 이자안심: 자녀25세 미만을 신청자 나이에 넣지 않음. 자녀2명을 전체 가구원 수2명으로 넣지 않음. 신혼부부와 다자녀 소득한도 분리.
- 건강보험료 지원: 노인가구의65세 조건을 장애인·한부모가족 전체에 적용하지 않음.
- 영암형공공주택: 전입예정자 자격, 신혼부부 연령 적용 범위, 근로/사업/농업 소득증빙 선택지를 별도 표시.
- 학교/기업/마을 대상 자료는 개인 복지 추천 목록과 구분 필요. 학교 수·직원 수·차량 수를 가구원 수로 만들지 않음.
- 원문 `영안군`은 오기 후보로만 표시하고 `영암군`으로 자동 정정하지 않음.

## 다음 수집 때의 재사용

현재 90건은 원문 두 필드의 SHA-256과 추출값이 연결돼 있습니다. 원문이 같을 때만 대조한 값을 재사용합니다.
원문이 바뀌거나 새 ID가 들어오면 이전 보정값을 적용하지 않고 보수적 일반규칙 후보와 `review_required=true`를 남깁니다.
일반규칙은 모든 한국어 표현을 해석하는 모델이 아닙니다. 새 조건은 검토 후 규칙에 반영해야 합니다.
규칙 파일을 수정할 때는 원문 인용을 함께 보존하세요. 제목·연락처·예상 정책을 근거로 조건을 채우지 않습니다.

수집이 성공한 경우에만 후처리하는 PowerShell 예시:

```powershell
python .\scripts\collect_yeongam_benefits.py --source both
if ($LASTEXITCODE -eq 0) { python .\scripts\structure_welfare_eligibility.py }
```

자동 실행 예약은 별도입니다. 코드 실행 자체로 스케줄러가 설치되지는 않습니다.

## Git 전달

작업 대상은 `feature/data`입니다. `develop`/`develop_v2`에는 직접 push/merge하지 않습니다.
새 작업 시작 시 저장소 지침을 확인하고, 현재 브랜치·작업 상태를 확인합니다. 다른 변경이 있거나 충돌이 나오면 임의 덮어쓰기/강제푸시하지 않습니다.
원격 `feature/data`에 새 작업이 있다면 파일 추가 전에 `git pull --ff-only origin feature/data`로 확인합니다. 실패하면 백엔드 담당자와 확인하세요.
아래 파일만 스테이징하여 검토하고 커밋합니다.

```powershell
git add scripts/structure_welfare_eligibility.py scripts/welfare_eligibility_rules.json scripts/test_welfare_eligibility.py scripts/README_eligibility.md scripts/data/yeongam_benefits.structured.json scripts/data/yeongam_benefits.eligibility_review.json scripts/data/yeongam_benefits.eligibility_review.md
git diff --cached --stat
git diff --cached --check
git commit -m "Structure eight eligibility fields for Yeongam welfare data"
git push origin feature/data
```

새 스크립트는 인증키를 읽거나 API를 호출하지 않습니다. 원본 수집 스크립트는 그대로 유지합니다.
검토·머지·실제 시스템 연결은 팀원이 진행합니다.
