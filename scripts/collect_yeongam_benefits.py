#!/usr/bin/env python3
"""Collect public welfare APIs into JSON only; Python 3.10+, standard library."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

SCRIPTS_DIR = Path(__file__).resolve().parent
LOCAL_BASE = "https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations"
GOV24_BASE = "https://api.odcloud.kr/api/gov24/v3"
DOCUMENTATION = {
    "bokjiro": "https://www.data.go.kr/data/15108347/openapi.do",
    "gov24": "https://www.data.go.kr/data/15113968/openapi.do",
}
MAX_RESPONSE_BYTES = 8 * 1024 * 1024


class CollectionError(Exception):
    """A safe, user-facing error message without URLs or credentials."""


def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def text(value):
    return str(value).strip() if value is not None and str(value).strip() else None


def key_for(source):
    specific = "BOKJIRO_SERVICE_KEY" if source == "bokjiro" else "GOV24_SERVICE_KEY"
    key = os.environ.get(specific) or os.environ.get("DATA_GO_KR_SERVICE_KEY")
    if not key or key.strip() in {"YOUR_KEY", "YOUR_API_KEY", "여기에_인증키"}:
        raise CollectionError(f"{specific} 또는 DATA_GO_KR_SERVICE_KEY 환경변수를 설정하세요.")
    # urlencode below performs the one necessary URL-encoding step.
    return urllib.parse.unquote(key.strip())


def integer(value, label):
    try:
        n = int(value)
        if n < 0:
            raise ValueError
        return n
    except (TypeError, ValueError):
        raise CollectionError(f"{label}: 유효한 건수가 없는 응답입니다.") from None


def xml_value(node):
    if not list(node):
        return (node.text or "").strip() or None
    result = {}
    for child in node:
        tag = child.tag.rsplit("}", 1)[-1]
        value = xml_value(child)
        if tag in result:
            if not isinstance(result[tag], list):
                result[tag] = [result[tag]]
            result[tag].append(value)
        else:
            result[tag] = value
    return result


def parse_xml(data):
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise CollectionError("허용되지 않는 XML 선언이 포함된 응답입니다.")
    try:
        root = ET.fromstring(data)
    except ET.ParseError:
        raise CollectionError("XML 응답을 해석하지 못했습니다.") from None
    for node in root.iter():
        node.tag = node.tag.rsplit("}", 1)[-1]
    error = root.find(".//returnReasonCode")
    code = root.find(".//resultCode")
    if root.tag in {"returnReasonCode", "resultCode"}:
        code = root
    if error is not None or code is not None and (code.text or "").strip() not in {"0", "00", "0000"}:
        value = (error.text if error is not None else code.text) or "UNKNOWN"
        safe_code = value if re.fullmatch(r"[0-9]{1,4}", value) else "UNKNOWN"
        raise CollectionError(f"API 업무 오류({safe_code}). 인증·한도·요청변수를 확인하세요.")
    if root.tag.lower() in {"html", "error"}:
        raise CollectionError("API 데이터 대신 오류 문서가 반환됐습니다.")
    return root


class Client:
    def __init__(self, max_requests=800, delay=0.5, timeout=30):
        self.max_requests, self.delay, self.timeout = max_requests, delay, timeout
        self.requests = 0

    def get(self, base, operation, params, source):
        params = dict(params, serviceKey=key_for(source))
        url = f"{base}/{operation}?{urllib.parse.urlencode(params)}"
        for attempt in range(3):
            if self.requests >= self.max_requests:
                raise CollectionError("실행 호출 예산 초과. 기존 JSON은 유지합니다.")
            if self.requests:
                time.sleep(self.delay)
            self.requests += 1
            request = urllib.request.Request(url, headers={"User-Agent": "M-AI-WelfareCollector/1.0"})
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    data = response.read(MAX_RESPONSE_BYTES + 1)
                if len(data) > MAX_RESPONSE_BYTES:
                    raise CollectionError("응답 크기 제한 초과. 페이지 크기를 줄이세요.")
                return data
            except urllib.error.HTTPError as exc:
                # Never include str(exc), request URLs, or error bodies in logs.
                if (exc.code == 429 or 500 <= exc.code <= 599) and attempt < 2:
                    time.sleep(2 ** attempt)
                    continue
                raise CollectionError(f"{source}: HTTP {exc.code}. 인증·한도·서버 상태를 확인하세요.") from None
            except (urllib.error.URLError, TimeoutError, OSError):
                if attempt < 2:
                    time.sleep(2 ** attempt)
                    continue
                raise CollectionError(f"{source}: 연결 실패. 기존 JSON은 유지합니다.") from None
        raise CollectionError("API 요청 실패")

    def local(self, operation, params):
        return parse_xml(self.get(LOCAL_BASE, operation, params, "bokjiro"))

    def gov24(self, operation, params):
        raw = self.get(GOV24_BASE, operation, dict(params, returnType="JSON"), "gov24")
        try:
            value = json.loads(raw)
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise CollectionError("gov24: JSON 데이터 대신 다른 응답이 반환됐습니다.") from None
        if not isinstance(value, dict) or not isinstance(value.get("data"), list):
            raise CollectionError("gov24: 성공 응답 구조가 아닙니다.")
        if not all(isinstance(row, dict) for row in value["data"]):
            raise CollectionError("gov24: 서비스 행 구조가 올바르지 않습니다.")
        return value


def safe_url(value):
    value = text(value)
    return value if value and urllib.parse.urlsplit(value).scheme in {"http", "https"} else None


def date_value(value):
    value = text(value)
    if not value:
        return None
    for fmt in ("%Y%m%d", "%Y-%m-%d", "%Y.%m.%d", "%Y/%m/%d"):
        try:
            return dt.datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            pass
    return None


def application_dates(value):
    # Only two explicit full dates; never infer dates from '상시', budgets,
    # program dates, posting dates, or ambiguous month/day fragments.
    value = text(value) or ""
    match = re.fullmatch(
        r"\s*(\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2})\s*[~～∼]\s*"
        r"(\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2})\s*", value
    )
    if match:
        start, end = date_value(match[1]), date_value(match[2])
        if start and end and start <= end:
            return start, end
    return None, None


def as_list(value):
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def contacts(value):
    values = []
    for item in as_list(value):
        if isinstance(item, dict):
            label, detail = text(item.get("wlfareInfoReldNm")), text(item.get("wlfareInfoReldCn"))
            joined = ": ".join(x for x in (label, detail) if x)
            if joined:
                values.append(joined)
    return "\n".join(values) or None


def normalize(source, item, detail, collected_at):
    if source == "bokjiro":
        record = {
            "external_id": text(item.get("servId")),
            "title": text(detail.get("servNm")),
            "content": text(detail.get("alwServCn")) or text(detail.get("servDgst")),
            "eligibility_summary": text(detail.get("sprtTrgtCn")),
            "selection_criteria": text(detail.get("slctCritCn")),
            "application_period_text": None,
            "application_method": text(detail.get("aplyMtdCn")) or text(detail.get("aplyMtdNm")),
            "responsible_agency": " ".join(x for x in (text(detail.get("ctpvNm")), text(detail.get("sggNm"))) if x) or None,
            "responsible_department": text(detail.get("bizChrDeptNm")),
            "contact": contacts(detail.get("inqplCtadrList")),
            "application_place": None,
            "required_documents": None,
            "source_updated_at": text(detail.get("lastModYmd")),
            "source_url": safe_url(item.get("servDtlLink")),
            "program_start_date": date_value(detail.get("enfcBgngYmd")),
            "program_end_date": date_value(detail.get("enfcEndYmd")),
        }
    else:
        record = {
            "external_id": text(item.get("서비스ID")),
            "title": text(detail.get("서비스명")),
            "content": text(detail.get("지원내용")) or text(detail.get("서비스목적")),
            "eligibility_summary": text(detail.get("지원대상")),
            "selection_criteria": text(detail.get("선정기준")),
            "application_period_text": text(detail.get("신청기한")),
            "application_method": text(detail.get("신청방법")),
            "responsible_agency": text(detail.get("소관기관명")) or text(item.get("소관기관명")),
            "responsible_department": text(item.get("부서명")),
            "contact": text(detail.get("문의처")) or text(item.get("전화문의")),
            "application_place": text(detail.get("접수기관명")) or text(item.get("접수기관")),
            "required_documents": text(detail.get("구비서류")),
            "source_updated_at": text(detail.get("수정일시")),
            "source_url": safe_url(item.get("상세조회URL")),
            "program_start_date": None,
            "program_end_date": None,
        }
    record["application_start_date"], record["application_end_date"] = application_dates(record["application_period_text"])
    record.update(source=source, collected_at=collected_at, documentation_url=DOCUMENTATION[source])
    if not record["external_id"] or not record["title"]:
        raise CollectionError(f"{source}: 서비스 식별자 또는 제목이 없어 저장을 중단합니다.")
    required = ("eligibility_summary", "application_start_date", "application_end_date",
                "application_method", "responsible_agency", "contact", "source_updated_at", "source_url")
    record["missing_fields"] = [field for field in required if record[field] is None]
    record["raw"] = {"list": item, "detail": detail}
    return record


def collect(client, source, region, province, limit, collected_at):
    items, expected, page, seen = [], None, 1, set()
    while True:
        if source == "bokjiro":
            params = {"pageNo": page, "numOfRows": 100, "sggNm": region}
            if province:
                params["ctpvNm"] = province
            root = client.local("LcgvWelfarelist", params)
            total = integer(root.findtext(".//totalCount"), "bokjiro totalCount")
            rows = [xml_value(node) for node in root.findall(".//servList")]
            id_key, region_key = "servId", "sggNm"
        else:
            payload = client.gov24("serviceList", {"page": page, "perPage": 100, "cond[소관기관명::LIKE]": region})
            total = integer(payload.get("matchCount", payload.get("totalCount")), "gov24 matchCount")
            rows = payload["data"]
            id_key, region_key = "서비스ID", "소관기관명"
        if expected is not None and total != expected:
            raise CollectionError(f"{source}: 수집 중 목록 건수가 변경됐습니다. 다시 실행하세요.")
        expected = total
        for row in rows:
            if not isinstance(row, dict) or not text(row.get(id_key)):
                raise CollectionError(f"{source}: 목록의 서비스 ID가 없습니다.")
            actual_region = text(row.get(region_key)) or ""
            if (source == "bokjiro" and actual_region != region) or (source == "gov24" and region not in actual_region):
                raise CollectionError(f"{source}: 지역 필터와 다른 행이 반환돼 저장을 중단합니다.")
            if province and source == "bokjiro" and text(row.get("ctpvNm")) != province:
                raise CollectionError("bokjiro: 시도 필터와 다른 행이 반환됐습니다.")
            if row[id_key] in seen:
                raise CollectionError(f"{source}: 페이지 간 중복 ID가 발견돼 재수집이 필요합니다.")
            seen.add(row[id_key])
            items.append(row)
        if limit is not None and len(items) >= limit:
            items = items[:limit]
            break
        if len(items) == total:
            break
        if not rows or len(items) > total:
            raise CollectionError(f"{source}: 목록 건수가 맞지 않아 기존 JSON을 유지합니다.")
        page += 1
    if not items:
        raise CollectionError(f"{source}: {region} 검색결과가 0건입니다. 필터 등록값을 확인하세요. 기존 JSON 유지.")
    result = []
    for item in items:
        service_id = item[id_key]
        if source == "bokjiro":
            root = client.local("LcgvWelfaredetailed", {"servId": service_id})
            detail = next((xml_value(node) for node in root.iter() if node.find("servId") is not None and node.find("servNm") is not None), None)
            detail_id = detail.get("servId") if isinstance(detail, dict) else None
        else:
            payload = client.gov24("serviceDetail", {"page": 1, "perPage": 2, "cond[서비스ID::EQ]": service_id})
            if len(payload["data"]) != 1:
                raise CollectionError("gov24: 상세조회가 정확히 한 건을 반환하지 않았습니다.")
            detail = payload["data"][0]
            detail_id = detail.get("서비스ID")
        if text(detail_id) != text(service_id):
            raise CollectionError(f"{source}: 목록/상세의 ID가 일치하지 않습니다.")
        result.append(normalize(source, item, detail, collected_at))
    return result, {"source": source, "matched_count": expected, "collected_count": len(result),
                    "complete": len(result) == expected, "documentation_url": DOCUMENTATION[source]}


def output_path(value):
    path = Path(value).resolve()
    try:
        path.relative_to(SCRIPTS_DIR)
    except ValueError:
        raise CollectionError("출력 경로는 이 스크립트가 있는 scripts 폴더 내부여야 합니다.") from None
    if path.suffix.lower() != ".json":
        raise CollectionError("출력 파일은 .json 확장자여야 합니다.")
    return path


def atomic_write(path, payload):
    encoded = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".welfare-", suffix=".tmp", delete=False) as handle:
            temp_path = Path(handle.name)
            handle.write(encoded)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if temp_path and temp_path.exists():
            temp_path.unlink()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=["both", "bokjiro", "gov24"], default="both")
    parser.add_argument("--region", default="영암군")
    parser.add_argument("--province", help="복지로에 등록된 정확한 시도명. 생략하면 시군구명만 사용.")
    parser.add_argument("--output", help="scripts 내부 JSON 경로. 생략 시 scripts/data/yeongam_benefits.json")
    parser.add_argument("--limit", type=int, help="API별 시험 수집 건수. 표본임을 메타데이터에 표시.")
    parser.add_argument("--max-requests", type=int, default=800, help="재시도 포함 실행당 총 호출 상한(일일 사용량 조회 기능 아님)")
    parser.add_argument("--delay", type=float, default=0.5)
    args = parser.parse_args(argv)
    if (args.limit is not None and args.limit < 1) or args.max_requests < 1 or args.delay < 0:
        parser.error("limit/max-requests는 양수, delay는 0 이상이어야 합니다.")
    if not args.region.strip():
        parser.error("region은 비어 있을 수 없습니다.")
    filename = "yeongam_benefits.sample.json" if args.limit else "yeongam_benefits.json"
    sources = ["bokjiro", "gov24"] if args.source == "both" else [args.source]
    try:
        path = output_path(args.output or SCRIPTS_DIR / "data" / filename)
        for source in sources:
            key_for(source)
        collected_at = now_iso()
        client = Client(max_requests=args.max_requests, delay=args.delay)
        records, summaries = [], []
        for source in sources:
            rows, summary = collect(client, source, args.region, args.province, args.limit, collected_at)
            records.extend(rows)
            summaries.append(summary)
        payload = {"schema_version": "1.0", "kind": "welfare_benefit_catalog", "region": args.region,
                   "collected_at": collected_at, "sample_limit_per_source": args.limit,
                   "complete": all(s["complete"] for s in summaries),
                   "scope": "해당 시군구 소관 서비스. 전국·광역 혜택 및 군청 일반 공지 전체는 포함하지 않음.",
                   "request_count": client.requests, "source_summaries": summaries, "records": records}
        # Catch an accidentally reflected service key before writing anything.
        serialized = json.dumps(payload, ensure_ascii=False)
        if any(key_for(source) in serialized for source in sources):
            raise CollectionError("응답에 인증키가 포함돼 저장을 중단했습니다.")
        atomic_write(path, payload)
        print(f"저장 완료: {path.name} / {len(records)}건 / 호출 {client.requests}회 / complete={payload['complete']}")
        return 0
    except CollectionError as exc:
        print(f"수집 실패: {exc}", file=sys.stderr)
        return 2
    except OSError:
        print("수집 실패: 파일 저장 권한·디스크 공간을 확인하세요. 원격 오류 URL은 출력하지 않습니다.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
