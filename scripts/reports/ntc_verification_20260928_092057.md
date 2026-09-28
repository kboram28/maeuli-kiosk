# API-NTC-01~04 개발 서버 실제 연동 확인 보고서

- 대상 서버: `http://211.233.192.254/api` (네이버클라우드, 팀 공용 개발 서버)
- 대조 문서: `M-AI_API_명세서_v15.2_2026-09-27.docx`
- 실행 시각: 2026-09-28 09:20:57 ~ 09:21:18 (KST), 총 23건 호출
- 원본 로그(요청·응답 전체, 그대로): `scripts/reports/ntc_verification_20260928_092057.json`
- 원본 로그 SHA-256: `33648bc4c97d43f289736156330a868261033e4ff3c34ba8c8340b31c2fcf01f`
- 실행 계정: 박순자(1951-07-04) 본인 확인 세션, 단말 키 `dev-kiosk-key`
- 실행 스크립트: `scripts/verify_notice_ntc.py`

## 요약

| API | 정상 동작 | HTTP 상태·오류 코드 | v15.2 문서와 다른 점 |
|---|---|---|---|
| API-NTC-01 목록 | ✅ | 200 / 401 SESSION_INVALID(세션 없음) | `date` 쿼리 파라미터 미구현 |
| API-NTC-02 상세 | ✅ | 200 / 400 VALIDATION_FAILED / 410 NOTICE_UNAVAILABLE | 없음(문서와 일치) |
| API-NTC-03 재생 이벤트 | ✅ | 200 / 400 VALIDATION_FAILED / 410 NOTICE_UNAVAILABLE | 문서에 없는 410 케이스 존재(없는 버전), event 값이 문서보다 많음(호환용) |
| API-NTC-04 질문 | ✅(답변 로직 정상) | 200 / 400 / 410 | **4건 — 아래 상세 참고** |

## API-NTC-01 유효 공지 목록

- 정상 조회, 카테고리 필터(`category=NOTICE`) 정상 동작 확인.
- 세션 토큰 없이 호출 시 `401 SESSION_INVALID` (문서 2.4 공통 오류와 일치).
- **다른 점:** 문서의 `date(선택)` 쿼리 파라미터가 서버에 없음. 그 외 응답 필드(`items[{notice_id, version_no, category{code,label}, title, publish_start, as_of}], next_cursor, is_empty`)는 문서와 일치. 서버는 `event_date`를 항목마다 추가로 더 줌(필드 추가, 문서와 충돌 없음).

## API-NTC-02 공지 상세

- `version_no` 정상 지정 시 200, `fields{}`(등록 안 된 항목은 `not_stated`), `version_no·latest_version_no·changed` 모두 문서와 일치.
- `version_no` 누락 → `400 VALIDATION_FAILED` (문서 일치).
- 존재하지 않는 공지·버전 → `410 NOTICE_UNAVAILABLE` (문서의 "게시 중단·만료" 케이스와 같은 코드로 처리. 문서가 이 경우를 별도로 정의하지 않아 불일치 아님).
- `easy_description 또는 original_text(구분 표시)`: 서버는 둘 다 필드로 내려주고 값이 없는 쪽은 `null`(구분은 `text_kind` 필드로 함). 문서의 "둘 중 하나"와 표현 방식만 다르고 기능은 동일.

## API-NTC-03 공지 재생 이벤트 기록

- `start·complete·fail` 정상 기록, 응답에 `recorded·latest_version·stop_required` 모두 있음(문서 일치). `latest_version_no` 필드가 추가로 더 있음.
- `sentence_index` 음수 → `400 VALIDATION_FAILED` (문서 일치).
- **다른 점 1:** 존재하지 않는 `version_no`를 보내면 `410 NOTICE_UNAVAILABLE`이 나오는데, 문서의 이 API 오류표에는 `VALIDATION_FAILED`만 있고 `NOTICE_UNAVAILABLE`은 없음(2.4 공통 오류에도 명시 안 됨). 동작 자체는 합리적이나 문서에 없는 케이스.
- **다른 점 2:** `event` 값으로 문서의 4가지(`start·complete·stop·fail`) 외에 `pause·resume·replay`도 받음(과거 버전 호환용 주석 있음). 더 받는 것이라 충돌은 아님.

## API-NTC-04 공지 질문 — 다른 점 4건 (중요)

1. **`evidence`에 `doc_ref`·`as_of`가 없음.** 문서는 `evidence{doc_ref, field 또는 qna_id, version_no, as_of}`를 요구하는데, 서버는 `{field 또는 qna_id, version_no}`만 줌. 실제 응답: `"evidence": {"field": "how_to_apply", "version_no": 1}`.
2. **`contact_method` 필드가 없음.** 서버는 `contact`라는 이름으로만 줌(값 자체는 있음). 문서의 `contact_method`로는 안 나감.
3. **`admin_connect_option`이 아예 없음.** 문서는 이 필드(불리언, 시연 단계는 항상 false)를 요구하지만 서버 응답에 없음.
4. **오류 코드가 문서와 반대로 붙어 있음.**
   - 문서: `version_no` 없음 → `NOTICE_NOT_SELECTED`(400) / `topic`·`question_text` 둘 다 없음 → `VALIDATION_FAILED`(400)
   - 서버 실측: `version_no` 없음 → `VALIDATION_FAILED`(400) / `topic`·`question_text` 둘 다 없음 → `NOTICE_NOT_SELECTED`(400)
   - 즉 두 오류 코드가 서로 바뀌어 있음.
5. **참고(오류는 아님):** 존재하지 않는 공지·버전에 문서는 `RESOURCE_NOT_FOUND`(404)를 쓰라고 하는데, 서버는 "게시 중단·만료"와 같은 `NOTICE_UNAVAILABLE`(410)로 처리함. "아예 없음"과 "있었는데 못 봄"을 구분하지 않고 있음.

`result_type`(값: `no_answer`/`answered` 확인됨)과 `answer_sentences[]`는 서버가 기존 필드(`result`, `read_sentences`)에 별칭으로 같이 내려주고 있어 값 자체는 문서와 일치함.

## 부수 발견 (이번 검증과 별개)

세션 종료 테스트 중 `end_reason: "user_end"`가 `400 VALIDATION_FAILED`로 거절됨을 확인. 서버 문제가 아니라 **저희 쪽 테스트 스크립트가 애초에 유효하지 않은 값을 쓰고 있던 것**(정답은 `button·speech·no_response·no_touch·leave`)이라 스크립트를 수정함(`073b24e`). 공지 API와는 무관.
