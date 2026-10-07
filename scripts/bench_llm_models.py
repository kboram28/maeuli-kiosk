# -*- coding: utf-8 -*-
"""LLM 모델 속도·정확도 비교 스크립트 (개발용, 일회성).

실제 서비스 코드(app/ai/llm.py)는 건드리지 않고, 같은 프롬프트·스키마를 그대로 재사용해서
후보 모델들에 각각 호출해보고 응답 시간과 분류/추출 정확도를 비교한다.

실행: docker exec m-ai-api-1 python scripts/bench_llm_models.py
      docker exec m-ai-api-1 python scripts/bench_llm_models.py gpt-4o-mini   (모델 이름을 주면 그 모델만 돌린다)
(컨테이너 안에서 실행해야 OPENAI_API_KEY 등 .env 값과 langchain/openai 패키지를 그대로 쓸 수 있다)
"""
import sys
import time
from datetime import timedelta

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model

load_dotenv()

# ── 비교할 모델들. ──
# reasoning_effort: 이 모델이 reasoning_effort 파라미터를 지원하면 "none", 아니면 None(안 보냄).
MODELS = [
    {"name": "gpt-5.6-luna", "reasoning_effort": "none"},
    {"name": "gpt-4o-mini", "reasoning_effort": None},
    # gpt-5.6-luna 와 같은 계열이라 reasoning_effort="none"으로 우선 넣어둠.
    # 호출 시 이 파라미터 때문에 오류가 나면(예: "Unsupported parameter") None으로 바꿔서 다시 실행할 것.
    {"name": "gpt-6-luna", "reasoning_effort": "none"},
]

TRIALS = 2  # 케이스마다 이만큼 반복해서 평균 낸다


def build_model(cfg: dict):
    kwargs = {"model_provider": "openai", "temperature": 0}
    if cfg["reasoning_effort"]:
        kwargs["reasoning_effort"] = cfg["reasoning_effort"]
    return init_chat_model(cfg["name"], **kwargs)


# ── 실제 앱이 쓰는 프롬프트·스키마를 그대로 재사용 ──
from app.ai.nodes.supervisor import SUPERVISOR_SYSTEM, SupervisorDecision
from app.ai.nodes.market import MARKET_ORDER_SYSTEM, MarketOrderInfo

# 라우팅 케이스: (사용자 발화, 정답 route)
# "쌀 취소할게" 는 gpt-4o-mini 에서 실제로 잘못 분류됐던(market이 아니라 other로 감) 케이스다.
ROUTING_CASES = [
    ("장보고 싶어", "market"),
    ("품앗이 목록 보여줘", "pumasi"),
    ("요즘 마을에 무슨 소식 있어?", "village_info"),
    ("이제 그만할게", "exit_check"),
    ("쌀 취소할게", "market"),
    ("내가 지원한 거 취소할래", "pumasi"),
]

# 주문 추출 케이스: (사용자 발화, 검증 함수)
def _check_multi_item(result: MarketOrderInfo) -> bool:
    names = {item.product for item in result.items}
    qtys = {item.quantity for item in result.items}
    return len(result.items) == 3 and not result.wants_search and qtys == {1}

def _check_search(result: MarketOrderInfo) -> bool:
    return result.wants_search and not result.items

def _check_change_qty(result: MarketOrderInfo) -> bool:
    return len(result.items) == 1 and result.items[0].quantity == 3

EXTRACTION_CASES = [
    ("계란 하나, 물 하나, 우유 일리터 하나 시킬래", _check_multi_item),
    ("라면 있어?", _check_search),
    ("계란 3개로 바꿔줘", _check_change_qty),
]


# ── 기능별 세부 분류기·품앗이 모집 추출 (supervisor 다음 단계) ──
from app.ai.nodes.market import MARKET_SYSTEM, MarketDecision
from app.ai.nodes.pumasi import (
    PUMASI_SYSTEM, PumasiDecision, PUMASI_REQUEST_INFO_SYSTEM, PumasiRequestInfo,
)
from app.ai.nodes.notice import VILLAGE_ROUTER_SYSTEM, VillageDecision
from app.ai.services.list_filter import today_line
from app.core.time import now_kst

# 장터 분류 케이스: (사용자 발화, 현재 주문 진행 상태, 정답 intent)
MARKET_ROUTER_CASES = [
    ("라면 두 개 주문할래", None, "MARKET_PURCHASE"),
    ("라면 있어?", None, "MARKET_PURCHASE"),
    ("장터 언제 와?", None, "MARKET_VISIT"),
    ("장바구니 보여줘", None, "MARKET_CART"),
    ("담은 거 뭐 있어?", "collecting", "MARKET_CART"),
    ("내가 뭐 주문했지?", None, "MARKET_HISTORY"),
    ("쌀 취소할게", None, "MARKET_CANCEL"),
    ("계란 주문한 거 취소해줘", None, "MARKET_CANCEL"),
    ("어제 시킨 거 취소할래", None, "MARKET_CANCEL"),
    ("취소해", "confirming", "MARKET_PURCHASE"),
    ("취소할래", "confirming", "MARKET_PURCHASE"),
    ("안 살래", "confirming", "MARKET_PURCHASE"),
    ("응", "confirming", "MARKET_PURCHASE"),
    ("2개", "collecting", "MARKET_PURCHASE"),
]

# 품앗이 분류 케이스: (사용자 발화, 정답 intent)
PUMASI_ROUTER_CASES = [
    ("품앗이 뭐 있어?", "PUMASI_LIST"),
    ("이번 주에 하는 거 있나?", "PUMASI_LIST"),
    ("도와줄 일 있나?", "PUMASI_LIST"),
    ("고추 따는 거 내가 도울게", "PUMASI_APPLY"),
    ("나도 참여할래", "PUMASI_APPLY"),
    ("내일 감자 캐는데 사람 좀 구해줘", "PUMASI_REQUEST"),
    ("일손이 필요해", "PUMASI_REQUEST"),
    ("품앗이 취소할게", "PUMASI_CANCEL"),
    ("내가 지원한 거 취소할래", "PUMASI_CANCEL"),
    ("지원한 거 안 할래", "PUMASI_CANCEL"),
]

# 마을정보 분류 케이스: (사용자 발화, 현재 선택된 공지 ID, 정답 intent, 정답 notice_id — 상관없으면 None)
NOTICE_CATALOG = """1. N001: [지자체] 난방비 지원 신청 안내 - 저소득 가구 난방비 지원, 10월 31일까지 신청
2. N002: [마을이장] 마을회관 대청소 - 10월 5일 오전 9시 마을회관 앞 집합
3. N003: [지자체] 어르신 건강검진 - 10월 12일 보건소 무료 건강검진"""

VILLAGE_ROUTER_CASES = [
    ("마을 소식 보여줘", None, "NOTICE_BROWSE", None),
    ("복지 관련 공지만 보여줘", None, "NOTICE_BROWSE", None),
    ("이장님 공지 보여줘", None, "NOTICE_BROWSE", None),
    ("이번 주에 올라온 거 보여줘", "N001", "NOTICE_BROWSE", None),
    ("난방비 지원 보여줘", None, "NOTICE_QUESTION", "N001"),
    ("건강검진 언제야?", None, "NOTICE_QUESTION", "N003"),
    ("두 번째 거", None, "NOTICE_QUESTION", "N002"),
    ("언제까지야?", "N001", "NOTICE_QUESTION", "N001"),
    ("어디로 가면 돼?", "N002", "NOTICE_QUESTION", "N002"),
]

# 품앗이 모집 정보 추출 케이스: (사용자 발화, 현재 수집해야 하는 항목, 검증 함수)
def _tomorrow() -> str:
    return (now_kst().date() + timedelta(days=1)).isoformat()

def _check_request_all(r: PumasiRequestInfo) -> bool:
    return (
        not r.stop and r.time_slot_code == "MORNING" and r.headcount == 3
        and r.work_date == _tomorrow() and "고추" in (r.task or "") and "밭" in (r.place or "")
        and r.equipment is None and r.apply_deadline_at is None  # 말하지 않은 항목을 지어내면 안 된다
    )

def _check_request_no_guess(r: PumasiRequestInfo) -> bool:
    return (
        not r.stop and r.time_slot_code == "ALL_DAY" and r.headcount == 4 and "감자" in (r.task or "")
        and r.equipment is None and r.apply_deadline_at is None
    )

def _check_request_stop(r: PumasiRequestInfo) -> bool:
    return r.stop

PUMASI_REQUEST_CASES = [
    ("내일 오전에 우리 밭에서 고추 따는 거 세 명 필요해", None, _check_request_all),
    ("금요일 종일 감자 캐는 거 도와줄 사람 네 명 모집해줘", None, _check_request_no_guess),
    ("오후", "time_slot", lambda r: not r.stop and r.time_slot_code == "AFTERNOON"),
    ("하루 종일", "time_slot", lambda r: not r.stop and r.time_slot_code == "ALL_DAY"),
    ("마을회관", "place", lambda r: not r.stop and "마을회관" in (r.place or "")),
    ("두 명", "headcount", lambda r: not r.stop and r.headcount == 2),
    ("장갑이랑 호미", "equipment", lambda r: not r.stop and "장갑" in (r.equipment or "")),
    ("필요 없어", "equipment", lambda r: not r.stop and r.equipment == "없음"),
    ("10월 5일", "work_date", lambda r: not r.stop and (r.work_date or "").endswith("-10-05")),
    ("내일까지", "apply_deadline_at", lambda r: not r.stop and (r.apply_deadline_at or "").startswith(_tomorrow() + "T23:59")),
    ("아 됐다 필요없겠다", "place", _check_request_stop),
    ("그만할래", "headcount", _check_request_stop),
]


def run_market_router(model, case):
    text, phase, _ = case
    return model.with_structured_output(MarketDecision).invoke([
        {"role": "system", "content": MARKET_SYSTEM},
        {"role": "user", "content": f"""
현재 주문 진행 상태: {phase or "없음"}

사용자 발화:
{text}

판단 규칙:
- 상품 주문, 수량 입력, 주문 확인에 대한 응답은 MARKET_PURCHASE
- 장바구니 확인, 장바구니 보여줘, 담은 물건 확인은 MARKET_CART
- 주문 내역, 주문한 물건 확인, 내가 뭐 시켰는지 묻는 발화는 (내 신청내역 확인) MARKET_HISTORY
- 장터 방문 일정 문의는 MARKET_VISIT
- 이미 주문한 물건을 취소하거나 빼 달라는 발화는 MARKET_CANCEL
- 단, 현재 주문 진행 상태가 confirming 일 때 "취소해", "안 살래"는 지금 확인 중인 주문을 하지 않겠다는 답이므로 MARKET_PURCHASE
- 주문 진행 중이라도 사용자가 장바구니나 방문 일정을 명확하게 요청하면 해당 기능으로 전환한다.
- "그렇게 하자", "이대로 해", "응", "2개"처럼 현재 주문 문맥에 의존하는 발화는 MARKET_PURCHASE로 판단한다.
"""},
    ])


def run_pumasi_router(model, case):
    return model.with_structured_output(PumasiDecision).invoke([
        {"role": "system", "content": PUMASI_SYSTEM},
        {"role": "user", "content": case[0]},
    ])


def run_village_router(model, case):
    text, current_notice_id, _, _ = case
    return model.with_structured_output(VillageDecision).invoke([
        {"role": "system", "content": VILLAGE_ROUTER_SYSTEM},
        {"role": "user", "content": f"""
현재 공지 목록:
{NOTICE_CATALOG}

현재 선택된 공지 ID:
{current_notice_id or "없음"}

사용자 발화:
{text}
"""},
    ])


def run_pumasi_request(model, case):
    text, expected_field, _ = case
    return model.with_structured_output(PumasiRequestInfo).invoke([
        {"role": "system", "content": PUMASI_REQUEST_INFO_SYSTEM},
        {"role": "user", "content": f"""
{today_line()}
현재 수집해야 하는 항목: {expected_field}

사용자 응답:
{text}

현재 수집해야 하는 항목이 명시되어 있다면
사용자 응답을 그 항목의 값으로 우선 해석하라.
"""},
    ])


def _show_request(r: PumasiRequestInfo) -> str:
    return str({k: v for k, v in r.model_dump().items() if v not in (None, False)})

# (제목, 케이스 목록, 실행 함수, 정답 판정 함수(case, result), 케이스 표시, 결과 표시)
# 위 라우팅·주문 추출과 달리, 반복한 시도가 모두 맞아야 정답으로 센다 (시도마다 답이 달라지는 것도 잡기 위해).
EXTRA_SECTIONS = [
    ("장터 세부 분류", MARKET_ROUTER_CASES, run_market_router,
     lambda c, r: r.intent == c[2],
     lambda c: f"'{c[0]}' (주문 상태={c[1] or '없음'}) expected={c[2]}", lambda r: r.intent),
    ("품앗이 세부 분류", PUMASI_ROUTER_CASES, run_pumasi_router,
     lambda c, r: r.intent == c[1],
     lambda c: f"'{c[0]}' expected={c[1]}", lambda r: r.intent),
    ("마을정보 세부 분류", VILLAGE_ROUTER_CASES, run_village_router,
     lambda c, r: r.intent == c[2] and (c[3] is None or r.notice_id == c[3]),
     lambda c: f"'{c[0]}' (선택된 공지={c[1] or '없음'}) expected={c[2]}/{c[3] or '-'}",
     lambda r: f"{r.intent}/{r.notice_id or '-'}"),
    ("품앗이 모집 정보 추출", PUMASI_REQUEST_CASES, run_pumasi_request,
     lambda c, r: c[2](r),
     lambda c: f"'{c[0]}' (수집 항목={c[1]})", _show_request),
]


def run_routing(model, text: str):
    router = model.with_structured_output(SupervisorDecision)
    start = time.perf_counter()
    decision = router.invoke([
        {"role": "system", "content": SUPERVISOR_SYSTEM},
        {"role": "user", "content": f"""
현재 보고 있는 마을 공지: 없음
현재 진행 중인 기능: 없음
답을 기다리는 질문: 없음
사용자 발화: {text}
"""},
    ])
    elapsed = time.perf_counter() - start
    return decision.route, elapsed


def run_extraction(model, text: str):
    extractor = model.with_structured_output(MarketOrderInfo)
    start = time.perf_counter()
    result = extractor.invoke([
        {"role": "system", "content": MARKET_ORDER_SYSTEM},
        {"role": "user", "content": f"""
[장바구니]
(비어 있음)

수량을 아직 말하지 않은 상품:
{{'items': []}}

사용자에게 번호를 붙여 보여준 상품:
(없음)

사용자 발화:
{text}
"""},
    ])
    elapsed = time.perf_counter() - start
    return result, elapsed


def main():
    report_lines = []

    only = sys.argv[1:]  # 모델 이름을 주면 그 모델만 돌린다

    for cfg in MODELS:
        if only and cfg["name"] not in only:
            continue

        report_lines.append(f"\n{'='*60}\n모델: {cfg['name']}\n{'='*60}")
        try:
            model = build_model(cfg)
        except Exception as e:
            report_lines.append(f"  모델 초기화 실패: {e}")
            continue

        total_latency = 0.0
        total_calls = 0
        correct = 0
        total_checks = 0

        report_lines.append("-- 라우팅 분류 --")
        for text, expected in ROUTING_CASES:
            latencies = []
            got = None
            error = None
            for _ in range(TRIALS):
                try:
                    got, elapsed = run_routing(model, text)
                    latencies.append(elapsed)
                except Exception as e:
                    error = str(e)
                    break
            total_checks += 1
            if error:
                report_lines.append(f"  [오류] '{text}' -> {error}")
                continue
            avg = sum(latencies) / len(latencies)
            total_latency += sum(latencies)
            total_calls += len(latencies)
            ok = got == expected
            if ok:
                correct += 1
            mark = "O" if ok else "X"
            report_lines.append(
                f"  [{mark}] '{text}' -> got={got} expected={expected} 평균 {avg*1000:.0f}ms"
            )

        report_lines.append("-- 주문 추출 --")
        for text, check_fn in EXTRACTION_CASES:
            latencies = []
            result = None
            error = None
            for _ in range(TRIALS):
                try:
                    result, elapsed = run_extraction(model, text)
                    latencies.append(elapsed)
                except Exception as e:
                    error = str(e)
                    break
            total_checks += 1
            if error:
                report_lines.append(f"  [오류] '{text}' -> {error}")
                continue
            avg = sum(latencies) / len(latencies)
            total_latency += sum(latencies)
            total_calls += len(latencies)
            ok = check_fn(result)
            if ok:
                correct += 1
            mark = "O" if ok else "X"
            items_repr = [(i.product, i.quantity, i.remove) for i in result.items]
            report_lines.append(
                f"  [{mark}] '{text}' -> items={items_repr} wants_search={result.wants_search} 평균 {avg*1000:.0f}ms"
            )

        for title, cases, run_fn, check_fn, show_case, show_result in EXTRA_SECTIONS:
            report_lines.append(f"-- {title} --")
            for case in cases:
                latencies = []
                results = []
                error = None
                for _ in range(TRIALS):
                    try:
                        start = time.perf_counter()
                        results.append(run_fn(model, case))
                        latencies.append(time.perf_counter() - start)
                    except Exception as e:
                        error = str(e)
                        break
                total_checks += 1
                if error:
                    report_lines.append(f"  [오류] {show_case(case)} -> {error}")
                    continue
                avg = sum(latencies) / len(latencies)
                total_latency += sum(latencies)
                total_calls += len(latencies)
                ok = all(check_fn(case, r) for r in results)
                if ok:
                    correct += 1
                mark = "O" if ok else "X"
                got = " | ".join(dict.fromkeys(show_result(r) for r in results))
                report_lines.append(f"  [{mark}] {show_case(case)} -> got={got} 평균 {avg*1000:.0f}ms")

        if total_calls:
            report_lines.append(
                f"\n  요약: 정확도 {correct}/{total_checks}, 평균 응답 시간 {(total_latency/total_calls)*1000:.0f}ms"
            )

    output = "\n".join(report_lines)
    print(output)
    with open("scripts/bench_llm_models_result.txt", "w", encoding="utf-8") as f:
        f.write(output)


if __name__ == "__main__":
    main()
