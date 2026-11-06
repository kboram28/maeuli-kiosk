#!/usr/bin/env python3
"""Add eight eligibility objects to collected public benefits; no network/DB access."""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import hashlib
import html
import json
import os
from pathlib import Path
import re
import sys
import tempfile

SCRIPT_DIR = Path(__file__).resolve().parent
VERSION = "1.0.0"
INPUT_FIELDS = ("eligibility_summary", "selection_criteria")
FIELDS = ("age", "residency", "household", "income", "housing", "farming",
          "special_protection", "existing_support_exclusion")


class StructureError(Exception):
    pass


def blank_conditions():
    return {
        "age": {"min": None, "max": None},
        "residency": {"region": None, "min_years": None},
        "household": {"type": None, "size_min": None, "size_max": None},
        "income": {"basis": None, "level": None},
        "housing": {"condition": None},
        "farming": {"required": None},
        "special_protection": {"categories": []},
        "existing_support_exclusion": {"text": None},
    }


def source_signature(record):
    raw = json.dumps({f: record.get(f) for f in INPUT_FIELDS}, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def clean(value):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise StructureError("eligibility_summary/selection_criteria must be a string or null")
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value))).strip()


def active(value):
    if isinstance(value, dict):
        return any(active(v) for v in value.values())
    if isinstance(value, list):
        return bool(value)
    return value is not None and value != ""


def condition_patch(target, patch):
    if set(patch) - set(FIELDS):
        raise StructureError("review rules contain an unknown condition name")
    for field, values in patch.items():
        if not isinstance(values, dict) or set(values) - set(target[field]):
            raise StructureError(f"{field}: invalid condition structure")
        target[field].update(copy.deepcopy(values))


def level(operator, value, unit):
    return {"operator": operator, "value": value, "unit": unit}


def generic_extract(record, region):
    """Conservative fallback for new/changed records, always requiring review."""
    result = blank_conditions()
    combined = " ".join(clean(record.get(f)) for f in INPUT_FIELDS)
    # Explicit exclusion paragraphs are never a positive protection condition.
    positive = re.split(r"지원\s*제외|제외\s*대상", combined, maxsplit=1)[0]
    positive = re.sub(r"\([^)]*제외[^)]*\)", " ", positive)
    notes = ["신규 또는 원문 변경 항목: 일반 규칙의 후보값을 원문과 대조해야 합니다."]
    ambiguous_age = bool(re.search(r"자녀|세대주|부\s*또는\s*모|부부|가형|나형|또는|이거나|세대|일반주민", combined))
    ranges = re.findall(r"(?<!\d)(\d{1,3})\s*(?:세\s*(?:이상)?\s*)?[~～∼]\s*(\d{1,3})\s*세\s*(?:이하)?", positive)
    minimum = re.findall(r"(?<!\d)(\d{1,3})\s*세\s*(이상|초과)", positive)
    maximum = re.findall(r"(?<!\d)(\d{1,3})\s*세\s*(이하|미만)", positive)
    bounds = {(int(a), int(b)) for a, b in ranges}
    if not ambiguous_age:
        if len(bounds) == 1:
            low, high = next(iter(bounds))
            result["age"] = {"min": low, "max": high}
        elif not bounds and len(set(minimum)) <= 1 and len(set(maximum)) <= 1:
            if minimum:
                n, op = minimum[0]
                result["age"]["min"] = int(n) + (op == "초과")
            if maximum:
                n, op = maximum[0]
                result["age"]["max"] = int(n) - (op == "미만")
        else:
            notes.append("연령이 여러 대상/분기에 걸쳐 있어 공통 연령을 확정하지 않았습니다.")
    elif ranges or minimum or maximum:
        notes.append("연령의 적용 대상이 신청자/자녀/세대주 중 누구인지 검토가 필요합니다.")
    if region and re.search(re.escape(region) + r".{0,25}(?:거주|주민등록|주소|전입)|주민등록.{0,15}" + re.escape(region), positive):
        result["residency"]["region"] = region
    # Do not assign a previous residence or an application deadline to min_years.
    duration = re.findall(r"(?<!\d)(\d+(?:\.\d+)?)\s*(년|개월)\s*이상.{0,15}(?:거주|주소|주민등록)|(?<!\d)(\d+(?:\.\d+)?)\s*(년|개월)\s*이상\s*주소", positive)
    if result["residency"]["region"] and len(set(duration)) == 1 and not re.search(r"타\s*시군구|농어촌\s*이외|거주하다가|전입하여|1차|2,3차", positive):
        a, unit, b, unit2 = duration[0]
        result["residency"]["min_years"] = float(a or b) / (12 if (unit or unit2) == "개월" else 1)
    if re.search(r"(?:1인\s*가구|일인\s*가구)", positive):
        result["household"] = {"type": "single_person", "size_min": 1, "size_max": 1}
    if "무주택" in positive:
        result["housing"]["condition"] = "무주택"
    elif "민간 월세주택" in positive:
        result["housing"]["condition"] = "민간 월세주택 거주"
    if re.search(r"비농업인|농업에\s*종사하지\s*않", positive):
        result["farming"]["required"] = False
    elif re.search(r"농업인|재배농가|사육농가|농업\s*경영체|농업경영체|농업에\s*종사|경작.*농가", positive):
        if not re.search(r"또는|사업자등록증", positive):
            result["farming"]["required"] = True
    percents = re.findall(r"(?:기준\s*)?중위소득\s*(\d+(?:\.\d+)?)\s*%\s*(이하|미만|이상|초과)", positive)
    if len(set(percents)) == 1:
        n, op = percents[0]
        result["income"] = {"basis": "기준중위소득", "level": level({"이하": "lte", "미만": "lt", "이상": "gte", "초과": "gt"}[op], float(n), "percent")}
    elif len(set(percents)) > 1:
        notes.append("소득 기준이 여러 단계/대상으로 나뉘어 공통 소득 상한을 확정하지 않았습니다.")
    for pattern, name in ((r"등록\s*장애인|여성장애인", "장애인"), (r"한부모", "한부모가족"),
                          (r"국가보훈대상자|국가유공자", "국가보훈대상자"), (r"참전유공자", "참전유공자"),
                          (r"다문화\s*(?:가족|가정)", "다문화가족"), (r"가정위탁아동", "가정위탁아동")):
        if re.search(pattern, positive):
            result["special_protection"]["categories"].append(name)
    if re.search(r"일반주민|모든\s*군민|가족센터\s*이용자", positive):
        result["special_protection"]["categories"] = []
    if not combined:
        notes.append("두 원문 필드가 모두 비어 있습니다. 조건 없음으로 해석하지 마세요.")
    return result, notes


def validate_conditions(value):
    template = blank_conditions()
    if set(value) != set(template):
        raise StructureError("conditions must contain exactly 8 objects")
    for field in FIELDS:
        if not isinstance(value[field], dict) or set(value[field]) != set(template[field]):
            raise StructureError(f"{field}: invalid sub-field structure")
    for field, keys in (("age", ("min", "max")), ("household", ("size_min", "size_max"))):
        for key in keys:
            number = value[field][key]
            if number is not None and (type(number) is not int or number < 0):
                raise StructureError(f"{field}.{key}: must be an integer >= 0 or null")
        low, high = (value[field][k] for k in keys)
        if low is not None and high is not None and low > high:
            raise StructureError(f"{field}: min is greater than max")
    number = value["residency"]["min_years"]
    if number is not None and (type(number) not in (int, float) or number < 0):
        raise StructureError("min_years must be a number >= 0 or null")
    for field, key in (("residency", "region"), ("household", "type"), ("housing", "condition"),
                       ("income", "basis"), ("existing_support_exclusion", "text")):
        if value[field][key] is not None and not isinstance(value[field][key], str):
            raise StructureError(f"{field}.{key}: must be a string or null")
    if value["farming"]["required"] is not None and type(value["farming"]["required"]) is not bool:
        raise StructureError("farming.required must be true, false or null")
    categories = value["special_protection"]["categories"]
    if not isinstance(categories, list) or any(not isinstance(v, str) for v in categories) or len(set(categories)) != len(categories):
        raise StructureError("categories must be an array of unique strings")
    amount = value["income"]["level"]
    if amount is not None:
        if not isinstance(amount, dict) or set(amount) - {"operator", "value", "unit", "reference"} or not {"operator", "value", "unit"} <= set(amount):
            raise StructureError("invalid income.level structure")
        if amount["operator"] not in {"lte", "lt", "gte", "gt", "eq", "eq_reference", "lte_reference"}:
            raise StructureError("unsupported income comparison operator")
        if amount["value"] is not None and (type(amount["value"]) not in (int, float) or amount["value"] < 0):
            raise StructureError("income value must be a number >= 0 or null")


def structure_record(record, region, registry):
    if any(field in record for field in FIELDS) or "eligibility_extraction" in record:
        raise StructureError("input is already structured: use the raw collected JSON")
    identity = f"{record.get('source')}:{record.get('external_id')}"
    signature = source_signature(record)
    rule = registry.get("records", {}).get(identity)
    signature_matches = bool(rule and rule.get("source_text_sha256") == signature)
    if signature_matches:
        conditions = copy.deepcopy(rule["conditions"])
        notes = list(rule.get("review_reasons", []))
        method = "source_bound_curated_rules"
        alternatives = copy.deepcopy(rule.get("alternatives", []))
        evidence = copy.deepcopy(rule.get("field_evidence", {}))
        context = copy.deepcopy(rule.get("context", {}))
        for field, quotes in evidence.items():
            if field not in FIELDS:
                raise StructureError("invalid evidence field name")
            for quote in quotes:
                if quote.get("source_field") not in INPUT_FIELDS or not quote.get("quote") or quote["quote"] not in (record.get(quote["source_field"]) or ""):
                    raise StructureError(f"{identity}: evidence not found in source text")
        for field in FIELDS:
            if active(conditions[field]) and not evidence.get(field):
                raise StructureError(f"{identity}: {field} has no source evidence")
    else:
        conditions, notes = generic_extract(record, region)
        method, alternatives, evidence, context = "conservative_rule_candidates", [], {}, {}
        if rule:
            notes.insert(0, "이전에 대조한 원문과 SHA-256이 달라 기존 보정값을 적용하지 않았습니다.")
    validate_conditions(conditions)
    for branch in alternatives:
        merged = copy.deepcopy(conditions)
        condition_patch(merged, branch.get("conditions", {}))
        validate_conditions(merged)
        for quote in branch.get("evidence", []):
            if quote.get("source_field") not in INPUT_FIELDS or quote.get("quote") not in (record.get(quote.get("source_field")) or ""):
                raise StructureError(f"{identity}: invalid source evidence for target branch")
    result = copy.deepcopy(record)
    result.update(conditions)
    result["eligibility_extraction"] = {
        "schema_version": "1.0", "extractor_version": VERSION,
        "method": method, "source_fields": list(INPUT_FIELDS),
        "source_text_sha256": signature, "source_rule_applied": signature_matches,
        "review_required": bool(notes), "review_reasons": notes,
        "field_evidence": evidence, "context": context, "alternatives": alternatives,
        "missing_fields_mean_unstated_or_unresolved": True,
        "decision_scope": "필요조건 비교 보조. null은 조건 없음/수급 가능을 뜻하지 않음.",
    }
    return result


def transform(data, registry, generated_at=None):
    if not isinstance(data, dict) or not isinstance(data.get("records"), list):
        raise StructureError("collected JSON with a records array is required")
    if data.get("sample_limit_per_source") is not None or data.get("complete") is not True:
        raise StructureError("use a full collected JSON with complete=true, not a partial sample")
    identities = set()
    result = copy.deepcopy(data)
    result["records"] = []
    for record in data["records"]:
        if not isinstance(record, dict) or not record.get("source") or not record.get("external_id"):
            raise StructureError("each row needs source and external_id")
        identity = (record["source"], record["external_id"])
        if identity in identities:
            raise StructureError("duplicate source + external_id")
        identities.add(identity)
        result["records"].append(structure_record(record, data.get("region"), registry))
    result["eligibility_structure"] = {
        "schema_version": "1.0", "extractor_version": VERSION,
        "generated_at": generated_at or dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "record_count": len(result["records"]),
        "source_rule_count": sum(r["eligibility_extraction"]["source_rule_applied"] for r in result["records"]),
        "review_required_count": sum(r["eligibility_extraction"]["review_required"] for r in result["records"]),
        "field_populated_counts": {f: sum(active(r[f]) for r in result["records"]) for f in FIELDS},
        "notes": ["원본 API 필드는 변경하지 않음.", "원문 2개 필드만 추출 근거로 사용. 제목으로 조건 추정 금지.",
                  "대상 분기는 OR, 분기 내부 조건은 AND. 우선순위를 필수조건으로 사용하지 않음.",
                  "complete는 API 목록 수집 여부이며 조건 구조화의 완전성·신청 자격 판정을 뜻하지 않음."],
    }
    report = {"generated_at": result["eligibility_structure"]["generated_at"],
              "summary": result["eligibility_structure"], "records": []}
    for record in result["records"]:
        report["records"].append({"source": record["source"], "external_id": record["external_id"],
            "title": record.get("title"), **{f: record.get(f) for f in INPUT_FIELDS},
            "conditions": {f: record[f] for f in FIELDS},
            "extraction": record["eligibility_extraction"]})
    return result, report


def safe_output(path):
    path = Path(path).resolve()
    try:
        path.relative_to(SCRIPT_DIR)
    except ValueError:
        raise StructureError("output must be inside the scripts folder") from None
    if path.suffix.lower() != ".json":
        raise StructureError("output must have a .json extension")
    return path


def atomic_write(path, value):
    encoded = (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", prefix=".eligibility-", delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(encoded)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default=str(SCRIPT_DIR / "data/yeongam_benefits.json"))
    parser.add_argument("--output", default=str(SCRIPT_DIR / "data/yeongam_benefits.structured.json"))
    parser.add_argument("--review-output", default=str(SCRIPT_DIR / "data/yeongam_benefits.eligibility_review.json"))
    parser.add_argument("--rules", default=str(SCRIPT_DIR / "welfare_eligibility_rules.json"))
    args = parser.parse_args(argv)
    try:
        source_path, rules_path = Path(args.input).resolve(), Path(args.rules).resolve()
        out, review = safe_output(args.output), safe_output(args.review_output)
        if out == review or out in {source_path, rules_path} or review in {source_path, rules_path}:
            raise StructureError("cannot overwrite input or rules files, and the two output paths must differ")
        data = json.loads(source_path.read_text(encoding="utf-8-sig"))
        rules = json.loads(rules_path.read_text(encoding="utf-8-sig"))
        result, report = transform(data, rules)
        atomic_write(review, report)
        atomic_write(out, result)
        summary = result["eligibility_structure"]
        # [백엔드 수정] 261106 서버의 복지 자동 갱신(app/core/welfare_refresher.py)에서도 돌아 docker 로그에 찍히므로 영어로 쓴다
        print(f"[welfare_refresh] structure_done records={summary['record_count']} source_rules={summary['source_rule_count']} review_required={summary['review_required_count']}", flush=True)
        print(f"[welfare_refresh] structure_files result={out.name} review={review.name}", flush=True)
        return 0
    except (StructureError, OSError, UnicodeError, json.JSONDecodeError) as exc:
        message = str(exc) if isinstance(exc, StructureError) else "check input JSON, file paths and write permissions"
        print(f"[welfare_refresh] structure_failed reason={message}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
