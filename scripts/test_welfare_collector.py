"""Synthetic transport tests only; these fixtures are not actual welfare data."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

import collect_yeongam_benefits as c


def local_list(rows, total=None):
    entries = "".join(f"<servList><servId>{i}</servId><servNm>가상 시험</servNm><sggNm>영암군</sggNm><servDtlLink>https://example.invalid/{i}</servDtlLink></servList>" for i in rows)
    return c.parse_xml(f"<response><resultCode>00</resultCode><totalCount>{len(rows) if total is None else total}</totalCount>{entries}</response>".encode())


def local_detail(i):
    return c.parse_xml(f"<response><resultCode>00</resultCode><servId>{i}</servId><servNm>가상 시험 {i}</servNm><ctpvNm>시험시도</ctpvNm><sggNm>영암군</sggNm><enfcBgngYmd>20260101</enfcBgngYmd><enfcEndYmd>20261231</enfcEndYmd><sprtTrgtCn>시험 대상</sprtTrgtCn></response>".encode())


class CollectorTests(unittest.TestCase):
    def test_program_dates_never_become_application_dates(self):
        r = c.normalize("bokjiro", {"servId": "x"}, c.xml_value(local_detail("x")), "TEST")
        self.assertEqual(r["program_start_date"], "2026-01-01")
        self.assertIsNone(r["application_start_date"])
        self.assertIsNone(r["application_end_date"])
        self.assertIn("contact", r["missing_fields"])

    def test_only_unambiguous_date_ranges_are_split(self):
        self.assertEqual(c.application_dates("2026.09.01 ~ 2026.10.16"), ("2026-09-01", "2026-10-16"))
        for value in ("상시", "예산소진시", "9/1~10/16", "2026-10-16~2026-09-01", "2026-02-30~2026-03-10", "2026-01-01~2026-01-10, 2026-02-01~2026-02-10"):
            self.assertEqual(c.application_dates(value), (None, None))

    def test_api_errors_not_treated_as_empty_success(self):
        for payload in (b"<response><resultCode>22</resultCode></response>",
                        b"<OpenAPI_ServiceResponse><returnAuthMsg><returnReasonCode>30</returnReasonCode></returnAuthMsg></OpenAPI_ServiceResponse>",
                        b"<html>blocked</html>", b"<!DOCTYPE a><response/>"):
            with self.assertRaises(c.CollectionError):
                c.parse_xml(payload)

    def test_namespaced_and_repeated_xml_elements(self):
        root = c.parse_xml(b'<response xmlns="urn:test"><resultCode>00</resultCode><row>A</row><row>B</row></response>')
        self.assertEqual(c.xml_value(root)["row"], ["A", "B"])

    def test_pagination_and_detail_lookup(self):
        class Fake:
            def local(self, op, params):
                if op == "LcgvWelfaredetailed":
                    return local_detail(params["servId"])
                return local_list(["a"] if params["pageNo"] == 1 else ["b"], total=2)
        rows, summary = c.collect(Fake(), "bokjiro", "영암군", None, None, "TEST")
        self.assertEqual([r["external_id"] for r in rows], ["a", "b"])
        self.assertTrue(summary["complete"])

    def test_duplicates_mid_pagination_fail(self):
        class Fake:
            def local(self, op, params):
                return local_list(["a"], total=2)
        with self.assertRaises(c.CollectionError):
            c.collect(Fake(), "bokjiro", "영암군", None, None, "TEST")

    def test_mismatched_region_fails(self):
        class Fake:
            def gov24(self, op, params):
                return {"matchCount": 1, "data": [{"서비스ID": "a", "소관기관명": "다른군"}]}
        with self.assertRaises(c.CollectionError):
            c.collect(Fake(), "gov24", "영암군", None, None, "TEST")

    def test_detail_id_mismatch_fails(self):
        class Fake:
            def local(self, op, params):
                return local_detail("wrong") if op == "LcgvWelfaredetailed" else local_list(["a"])
        with self.assertRaises(c.CollectionError):
            c.collect(Fake(), "bokjiro", "영암군", None, None, "TEST")

    def test_zero_rows_does_not_replace_existing_catalog(self):
        class Fake:
            def local(self, op, params):
                return local_list([])
        with self.assertRaises(c.CollectionError):
            c.collect(Fake(), "bokjiro", "영암군", None, None, "TEST")

    def test_sample_is_marked_incomplete(self):
        class Fake:
            def local(self, op, params):
                return local_detail(params["servId"]) if op == "LcgvWelfaredetailed" else local_list(["a", "b"], total=2)
        rows, summary = c.collect(Fake(), "bokjiro", "영암군", None, 1, "TEST")
        self.assertEqual(len(rows), 1)
        self.assertFalse(summary["complete"])

    def test_gov24_uses_match_count_not_national_total(self):
        class Fake:
            def gov24(self, op, params):
                if op == "serviceList":
                    return {"totalCount": 10000, "matchCount": 1, "data": [{"서비스ID": "a", "소관기관명": "영암군"}]}
                return {"data": [{"서비스ID": "a", "서비스명": "가상 시험", "신청기한": "상시"}]}
        rows, summary = c.collect(Fake(), "gov24", "영암군", None, None, "TEST")
        self.assertTrue(summary["complete"])
        self.assertEqual(rows[0]["application_period_text"], "상시")
        self.assertIsNone(rows[0]["application_end_date"])

    def test_encoded_key_is_encoded_once(self):
        with patch.dict(os.environ, {"DATA_GO_KR_SERVICE_KEY": "abc%2Bdef%2Fghi%3D"}, clear=True):
            self.assertEqual(c.key_for("gov24"), "abc+def/ghi=")
            self.assertEqual(c.urllib.parse.urlencode({"serviceKey": c.key_for("gov24")}), "serviceKey=abc%2Bdef%2Fghi%3D")

    def test_http_error_never_prints_request_url_or_key(self):
        key = "private-secret-key-that-must-not-be-logged"
        err = urllib.error.HTTPError("https://example.invalid/?serviceKey=" + key, 403, "Forbidden", {}, None)
        with patch.dict(os.environ, {"DATA_GO_KR_SERVICE_KEY": key}, clear=True), patch.object(c.urllib.request, "urlopen", side_effect=err):
            with self.assertRaises(c.CollectionError) as caught:
                c.Client(delay=0).get(c.GOV24_BASE, "serviceList", {}, "gov24")
        self.assertNotIn(key, str(caught.exception))
        self.assertNotIn("https", str(caught.exception))

    def test_request_budget_counts_attempts(self):
        with patch.dict(os.environ, {"DATA_GO_KR_SERVICE_KEY": "private-key"}, clear=True):
            with self.assertRaises(c.CollectionError):
                c.Client(max_requests=0).get(c.GOV24_BASE, "serviceList", {}, "gov24")

    def test_output_cannot_touch_app_or_db(self):
        with self.assertRaises(c.CollectionError):
            c.output_path(c.SCRIPTS_DIR.parent / "app" / "result.json")
        self.assertEqual(c.output_path(c.SCRIPTS_DIR / "data" / "result.json").parent.name, "data")

    def test_failure_of_second_api_preserves_previous_snapshot(self):
        with tempfile.TemporaryDirectory(dir=c.SCRIPTS_DIR) as folder:
            output = Path(folder) / "result.json"
            output.write_text("previous successful snapshot", encoding="utf-8")
            with patch.dict(os.environ, {"DATA_GO_KR_SERVICE_KEY": "private-key"}, clear=True), patch.object(c, "collect", side_effect=[([], {"complete": True}), c.CollectionError("second API failed")]):
                self.assertEqual(c.main(["--output", str(output)]), 2)
            self.assertEqual(output.read_text(encoding="utf-8"), "previous successful snapshot")

    def test_atomic_write_keeps_utf8_and_no_temporary_file(self):
        with tempfile.TemporaryDirectory(dir=c.SCRIPTS_DIR) as folder:
            output = Path(folder) / "result.json"
            c.atomic_write(output, {"title": "가상 시험"})
            self.assertEqual(json.loads(output.read_text(encoding="utf-8")), {"title": "가상 시험"})
            self.assertEqual(list(Path(folder).iterdir()), [output])


if __name__ == "__main__":
    unittest.main()
