"""하이브리드 검색 3단계 — POST /notices/search·/welfare-programs/search 뼈대 확인.
[백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 3단계).

여기 있는 테스트는 CI(OpenAI 키가 유효하지 않은 환경)에서도 항상 같은 결과가 나와야 하는
부분만 확인한다 — sq가 있을 때 실제로 뜻 검색이 맞혀 주는지(코사인 거리 기준값)는 평가
문장으로 맞추는 일(요청서 3단계, AI·BE 12/4~5)이라 여기서 다루지 않는다. 그 부분은 로컬에서
직접 호출해 확인했다(영암군 노인보청기 구입비 지원사업이 "귀가 안 들리는 사람을 돕는 돈"으로
실제로 1위에 옴 — 다만 지금 기본값 0.6보다 거리가 멀어 평가·조정이 필요함을 확인)."""


def test_notice_search_without_sq_matches_get_and_tags_keyword(kiosk):
    k = kiosk(None)
    get_items = k.get("/notices", params={"limit": 5}).json()["items"]
    post_body = k.post("/notices/search", json={"limit": 5}).json()
    assert post_body["items"]
    post_titles = [i["title"] for i in post_body["items"]]
    get_titles = [i["title"] for i in get_items]
    assert post_titles == get_titles  # sq 없으면 기존 GET과 똑같이 동작해야 한다 (요청서 3단계)
    assert all(i["match"] == "KEYWORD" for i in post_body["items"])


def test_notice_search_with_sq_never_500_and_keeps_keyword_first(kiosk):
    k = kiosk(None)
    # sq 임베딩이 성공하든(로컬) 실패하든(CI, 키 없음) 500을 내면 안 되고, 있으면 KEYWORD 묶음이 먼저
    out = k.post("/notices/search", json={"limit": 20, "q": ["마을"], "sq": "마을에 관련된 소식"})
    assert out.status_code == 200
    items = out.json()["items"]
    matches = [i["match"] for i in items]
    assert set(matches) <= {"KEYWORD", "SEMANTIC"}
    # KEYWORD 묶음 -> SEMANTIC 묶음 순서 (한쪽이 비어 있어도 성립)
    assert matches == sorted(matches, key=lambda m: m != "KEYWORD")
    ids = [i["notice_id"] for i in items]
    assert len(ids) == len(set(ids))  # 중복 없음


def test_welfare_search_without_sq_matches_get_and_tags_keyword(kiosk):
    k = kiosk(None)
    get_items = k.get("/welfare-programs", params={"limit": 5}).json()["items"]
    post_body = k.post("/welfare-programs/search", json={"limit": 5}).json()
    assert post_body["items"]
    assert [i["title"] for i in post_body["items"]] == [i["title"] for i in get_items]
    assert all(i["match"] == "KEYWORD" for i in post_body["items"])


def test_welfare_search_with_sq_never_500_and_keeps_keyword_first(kiosk):
    k = kiosk(None)
    out = k.post("/welfare-programs/search", json={"limit": 20, "q": ["지원"], "sq": "노인 지원 제도가 있나요"})
    assert out.status_code == 200
    items = out.json()["items"]
    matches = [i["match"] for i in items]
    assert set(matches) <= {"KEYWORD", "SEMANTIC"}
    assert matches == sorted(matches, key=lambda m: m != "KEYWORD")
    ids = [i["program_id"] for i in items]
    assert len(ids) == len(set(ids))
