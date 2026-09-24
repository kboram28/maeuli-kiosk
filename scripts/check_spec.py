"""명세서 ↔ 실제 API 대조 점검.

명세서(.docx 또는 .md/.txt)에서 API 목록(방식·경로·API ID·MVP 우선순위)을 뽑아서, 서버(FastAPI)에 실제로 열려 있는
경로와 비교한다. 명세를 고치거나 API 를 추가·수정한 뒤에 돌려서 빠지거나 어긋난 것을 찾는 용도.

  구현됨       명세의 방식+경로가 서버에 있음
  미구현       명세에는 있는데 서버에 없음 (MVP A → B → 그 밖 순서로 보여 준다)
  방식 불일치  경로는 같은데 방식(GET/POST 등)이 다름
  명세에 없음  서버에는 있는데 명세에 없음 (모델 호환용 경로 포함 — 아래 COMPAT 에 적어 두면 따로 표시)

사용법 (프로젝트 폴더 기준, 도커 안에서):
  docker compose exec api python -m scripts.check_spec 명세서.docx
  docker compose exec api python -m scripts.check_spec 명세서.docx --md report.md   # 보고서 파일로 저장
  옵션 --strict : MVP 우선순위 A 가 미구현이면 종료 코드 1 (점검 자동화용)

필드 이름까지 비교하지는 않는다(경로·방식·우선순위만). 응답 필드는 사람이 명세와 함께 확인한다.
"""
import argparse
import html
import re
import sys
import zipfile
from pathlib import Path

METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")

# 명세에 없지만 모델(AI)이 쓰는 호환용 경로. 명세를 정리할 때 이 경로를 없앨지 판단한다.
COMPAT = {
    ("GET", "/api/help-applications"): "모델 호환: 내 지원 내역 (명세는 GET /api/me/help-applications)",
    ("GET", "/api/help-applications/my"): "모델 호환: 내 확정 일정 (충돌 판단용, application_id 포함)",
    ("POST", "/api/help-applications/change"): "모델 호환: 지원 변경 (명세는 지원 API 의 replace_application_id)",
    ("PATCH", "/api/help-applications/{}/cancel"): "모델 호환: 지원 취소 (명세는 POST .../cancellations)",
    ("POST", "/api/ai/chat"): "AI 대화 (모델 연동 전용, 명세 밖)",
    ("POST", "/api/tts"): "음성 합성 (TTS 연동, 명세 밖)",
    ("GET", "/api/audio/{}"): "음성 파일 전달 (TTS 연동, 명세 밖)",
}
# 서버 문서·자동 경로는 제외
IGNORE_PREFIXES = ("/api/docs", "/api/openapi.json", "/docs", "/openapi.json")


def norm_path(path: str) -> str:
    """{requestId} · {request_id} 처럼 이름만 다른 경로 변수를 {} 로 통일하고, 쿼리·끝의 / 를 없앤다."""
    path = path.split("?")[0].rstrip("/")
    return re.sub(r"\{[^}]*\}", "{}", path) or "/"


def read_spec_text(path: Path) -> str:
    """.docx 는 문단·표 셀 경계를 살려서 텍스트로 바꾸고, .md/.txt 는 그대로 읽는다."""
    if path.suffix.lower() == ".docx":
        xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
        xml = re.sub(r"</w:tc>", " | ", xml)
        xml = re.sub(r"</w:tr>|</w:p>", "\n", xml)
        xml = re.sub(r"<w:tab/>", "\t", xml)
        text = html.unescape(re.sub(r"<[^>]+>", "", xml))
        # 표의 한 칸이 문단마다 줄로 나뉘므로 " | 칸" 으로 시작하는 줄을 앞 줄에 이어 붙여 한 행으로 만든다
        return re.sub(r"\n[ \t]*\|[ \t]*", " | ", text)
    return path.read_text(encoding="utf-8")


def _split_methods(text: str) -> list[str]:
    return [m for m in re.findall(r"[A-Z]+", text) if m in METHODS]


def parse_spec(text: str) -> dict:
    """명세 텍스트에서 API 를 뽑는다. 반환: {(방식, 정규화 경로): {"id", "path", "title", "priority"}}"""
    apis: dict[tuple, dict] = {}
    priority_by_endpoint: dict[tuple, tuple[str, str]] = {}

    lines = [re.sub(r"\s+", " ", ln).strip(" |") for ln in text.splitlines()]
    lines = [ln for ln in lines if ln]

    # 1) MVP 표: "MVP-09 | 품앗이 지원 | POST /api/help-requests/{requestId}/applications | 회원 | A"
    #    한 칸에 "GET /api/welfare-programs · /{programId}" 처럼 줄여 쓴 경로도 풀어서 읽는다.
    for ln in lines:
        cells = [c.strip() for c in ln.split("|")]
        if len(cells) < 5 or not re.fullmatch(r"MVP-\d\d", cells[0]):
            continue
        endpoint_cell = cells[2]
        prio = cells[4] if cells[4] in ("A", "B") else None
        if "/api" not in endpoint_cell:
            continue
        methods = _split_methods(endpoint_cell[:endpoint_cell.find("/api")])
        base = None
        for part in re.split(r"\s*·\s*", endpoint_cell[endpoint_cell.find("/api"):]):
            part = re.sub(r"\s*\(.*$", "", part).strip()          # "(= API-SES-01)" 같은 덧말 제거
            if part.startswith("/api"):
                base = part
            elif part.startswith("/") and base:
                part = base.rstrip("/") + part                     # "· /{programId}" 는 앞 경로에 이어 붙인다
            else:
                continue
            for method in methods:
                priority_by_endpoint[(method, norm_path(part))] = (cells[0], prio)

    # 2) 본문: 'API-XXX-NN 제목' 다음에 나오는 'METHOD · METHOD /api/경로' 줄 (=본문 API 명세의 머리)
    current_id, current_title = None, None
    for ln in lines:
        m = re.match(r"^(API-[A-Z]+-\d+)(?:\s+(.*))?$", ln)
        if m and "|" not in ln:
            current_id, current_title = m.group(1), (m.group(2) or "").strip()
            continue
        m = re.match(r"^((?:[A-Z]+\s*(?:·|\|)?\s*)+?)\s*(/api/[^\s|]+)\s*$", ln)
        if m and _split_methods(m.group(1)):
            for method in _split_methods(m.group(1)):
                key = (method, norm_path(m.group(2)))
                apis.setdefault(key, {"id": current_id, "path": m.group(2), "title": current_title, "priority": None})
            continue
        # 표 한 줄에 다 있는 형태: "API-MKT-17 | 장바구니 보기 | GET | /api/market/cart | ..."
        m = re.match(r"^(API-[A-Z]+-\d+)\s*\|\s*(.*?)\s*\|\s*((?:[A-Z]+(?:\s*·\s*)?)+)\s*\|\s*(/api/[^\s|]+)", ln)
        if m and _split_methods(m.group(3)):
            for method in _split_methods(m.group(3)):
                key = (method, norm_path(m.group(4)))
                apis.setdefault(key, {"id": m.group(1), "path": m.group(4), "title": m.group(2), "priority": None})

    # 3) MVP 표에만 있는 API 도 넣고, 우선순위(A/B)와 MVP 번호를 붙인다
    for key, (mvp_id, prio) in priority_by_endpoint.items():
        info = apis.setdefault(key, {"id": mvp_id, "path": key[1], "title": None, "priority": None})
        info["priority"] = prio
        info["mvp"] = mvp_id
    return apis


def load_routes() -> dict:
    """서버에 실제로 열려 있는 경로. 반환: {(방식, 정규화 경로): 원래 경로}"""
    from fastapi.routing import APIRoute

    from app.main import app

    routes: dict[tuple, str] = {}
    for r in app.routes:
        if not isinstance(r, APIRoute) or r.path.startswith(IGNORE_PREFIXES):
            continue
        for method in r.methods:
            if method in METHODS:
                routes[(method, norm_path(r.path))] = r.path
    return routes


def compare(spec: dict, routes: dict) -> dict:
    done, missing, method_diff = [], [], []
    routes_by_path: dict[str, set] = {}
    for (method, path), _ in routes.items():
        routes_by_path.setdefault(path, set()).add(method)

    for (method, path), info in spec.items():
        if (method, path) in routes:
            done.append((method, path, info))
        elif path in routes_by_path:
            method_diff.append((method, path, info, sorted(routes_by_path[path])))
        else:
            missing.append((method, path, info))

    spec_paths = {p for _, p in spec}
    extra = []
    for (method, path), original in routes.items():
        if (method, path) in spec:
            continue
        # 같은 경로가 다른 방식으로 명세에 있으면 '방식 불일치' 쪽에서 다룬다
        if path in spec_paths and any(p == path for _, p in spec):
            continue
        extra.append((method, path, original, COMPAT.get((method, path))))
    return {"done": done, "missing": missing, "method_diff": method_diff, "extra": extra}


def _prio_key(item):
    prio = item[2].get("priority")
    return ({"A": 0, "B": 1}.get(prio, 2), item[2].get("id") or "", item[1])


def render(result: dict, spec_count: int, route_count: int) -> str:
    out = ["# 명세서 ↔ API 대조 결과", "",
           f"- 명세서 API {spec_count}개 / 서버 경로 {route_count}개",
           f"- 구현됨 {len(result['done'])}개 · 미구현 {len(result['missing'])}개 · "
           f"방식 불일치 {len(result['method_diff'])}개 · 명세에 없음 {len(result['extra'])}개", ""]

    miss = sorted(result["missing"], key=_prio_key)
    for label, want in (("MVP 우선순위 A (시연에 꼭 필요)", "A"), ("MVP 우선순위 B", "B"), ("MVP 밖 (최종 단계)", None)):
        rows = [m for m in miss if m[2].get("priority") == want]
        out.append(f"## 미구현 — {label} ({len(rows)}개)")
        if not rows:
            out += ["- 없음", ""]
            continue
        for method, path, info in rows:
            tag = info.get("mvp") or info.get("id") or "-"
            out.append(f"- [{tag}] {method} {info['path']}" + (f" — {info['title']}" if info.get("title") else ""))
        out.append("")

    out.append(f"## 방식 불일치 ({len(result['method_diff'])}개)")
    if result["method_diff"]:
        for method, path, info, actual in result["method_diff"]:
            out.append(f"- [{info.get('mvp') or info.get('id') or '-'}] 명세 {method} {info['path']} ↔ 서버 {'/'.join(actual)}")
    else:
        out.append("- 없음")
    out.append("")

    out.append(f"## 서버에는 있는데 명세에 없음 ({len(result['extra'])}개)")
    compat = [e for e in result["extra"] if e[3]]
    other = [e for e in result["extra"] if not e[3]]
    for method, path, original, note in sorted(compat, key=lambda e: e[1]):
        out.append(f"- (호환) {method} {original} — {note}")
    for method, path, original, _ in sorted(other, key=lambda e: e[1]):
        out.append(f"- {method} {original}  ← 명세에 추가하거나 정리 필요")
    if not result["extra"]:
        out.append("- 없음")
    out.append("")

    done_a = sum(1 for _, _, i in result["done"] if i.get("priority") == "A")
    total_a = done_a + sum(1 for _, _, i in result["missing"] if i.get("priority") == "A")
    out.append(f"## 요약: MVP 우선순위 A {done_a}/{total_a} 구현")
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(description="명세서와 실제 API 를 대조합니다.")
    ap.add_argument("spec", help="명세서 파일 (.docx / .md / .txt)")
    ap.add_argument("--md", help="보고서를 이 파일에 저장")
    ap.add_argument("--strict", action="store_true", help="MVP 우선순위 A 가 미구현이면 종료 코드 1")
    args = ap.parse_args()

    spec = parse_spec(read_spec_text(Path(args.spec)))
    routes = load_routes()
    result = compare(spec, routes)
    report = render(result, len(spec), len(routes))
    print(report)
    if args.md:
        Path(args.md).write_text(report, encoding="utf-8")
        print(f"\n(보고서를 {args.md} 에 저장했습니다)")

    a_missing = [m for m in result["missing"] if m[2].get("priority") == "A"]
    return 1 if (args.strict and a_missing) else 0


if __name__ == "__main__":
    sys.exit(main())
