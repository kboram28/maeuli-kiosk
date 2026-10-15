"""Extraction regression tests against source texts and explicit edge cases."""
import copy
import json
from pathlib import Path
import tempfile
import unittest

import structure_welfare_eligibility as e


class EligibilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parent
        original = root / 'data/yeongam_benefits.json'
        if original.exists():
            cls.data = json.loads(original.read_text(encoding='utf-8-sig'))
        else:
            # The delivered result retains every source field. Reconstruct only
            # the original envelope for regression testing, without API calls.
            cls.data = json.loads((root / 'data/yeongam_benefits.structured.json').read_text(encoding='utf-8-sig'))
            cls.data.pop('eligibility_structure', None)
            for record in cls.data['records']:
                for name in (*e.FIELDS, 'eligibility_extraction'):
                    record.pop(name, None)
        cls.rules = json.loads((root / 'welfare_eligibility_rules.json').read_text(encoding='utf-8'))
        cls.output, cls.report = e.transform(cls.data, cls.rules, generated_at='TEST')
        cls.by_id = {r['external_id']: r for r in cls.output['records']}

    def test_all_90_rows_have_eight_valid_objects(self):
        self.assertEqual(len(self.output['records']), 90)
        for r in self.output['records']:
            e.validate_conditions({f: r[f] for f in e.FIELDS})

    def test_all_original_fields_and_order_are_unchanged(self):
        for before, after in zip(self.data['records'], self.output['records']):
            for name, value in before.items():
                self.assertEqual(value, after[name], (before['external_id'], name))
        for name, value in self.data.items():
            if name != 'records':
                self.assertEqual(value, self.output[name])

    def test_source_bound_rules_cover_snapshot(self):
        self.assertEqual(self.output['eligibility_structure']['source_rule_count'], 90)
        for r in self.output['records']:
            self.assertEqual(r['eligibility_extraction']['source_text_sha256'], e.source_signature(r))

    def test_each_populated_field_has_verbatim_evidence(self):
        for r in self.output['records']:
            evidence = r['eligibility_extraction']['field_evidence']
            for name in e.FIELDS:
                if e.active(r[name]):
                    self.assertTrue(evidence[name])
                    for item in evidence[name]:
                        self.assertIn(item['quote'], r[item['source_field']])

    def test_young_certificate_age_and_one_year_residence(self):
        r = self.by_id['WLF00006687']
        self.assertEqual(r['age'], {'min': 19, 'max': 49})
        self.assertEqual(r['residency'], {'region': '영암군', 'min_years': 1})

    def test_median_income_has_numeric_operator_and_unit(self):
        for identity in ('WLF00001480', '494000000114'):
            self.assertEqual(self.by_id[identity]['income'], {'basis': '기준중위소득', 'level': {'operator': 'lte', 'value': 120, 'unit': 'percent'}})

    def test_child_age_is_not_applicant_age(self):
        self.assertEqual(self.by_id['494000000175']['age'], {'min': None, 'max': None})
        self.assertEqual(self.by_id['494000000175']['eligibility_extraction']['context']['child_age']['max'], 11)
        self.assertEqual(self.by_id['494000000126']['age'], {'min': None, 'max': None})

    def test_child_count_is_not_household_size(self):
        r = self.by_id['494000000126']
        self.assertIsNone(r['household']['size_min'])
        self.assertIsNone(r['household']['size_max'])
        self.assertEqual(r['eligibility_extraction']['context']['children_min'], 2)

    def test_one_person_household_and_rental_condition(self):
        r = self.by_id['494000000130']
        self.assertEqual(r['household'], {'type': 'single_person', 'size_min': 1, 'size_max': 1})
        self.assertEqual(r['housing']['condition'], '민간 월세주택 거주')

    def test_previous_residence_is_not_current_minimum(self):
        move = self.by_id['494000000176']
        self.assertEqual(move['residency']['min_years'], 0.5)
        self.assertEqual(move['eligibility_extraction']['context']['previous_residency']['min_years'], 1)
        farm = self.by_id['494000000117']
        self.assertIsNone(farm['residency']['min_years'])
        self.assertEqual(farm['household']['size_min'], 2)
        self.assertEqual(farm['age']['max'], 65)

    def test_one_month_residence_is_converted_to_years(self):
        self.assertAlmostEqual(self.by_id['WLF00003505']['residency']['min_years'], 1 / 12)

    def test_disability_alternative_does_not_inherit_65_minimum(self):
        for identity in ('WLF00001196', '494000000104'):
            r = self.by_id[identity]
            self.assertIsNone(r['age']['min'])
            branch = next(a for a in r['eligibility_extraction']['alternatives'] if a['label'] == '장애인이 세대주인 세대')
            self.assertIsNone(branch['conditions']['age']['min'])

    def test_support_rates_are_not_income_ceiling(self):
        r = self.by_id['WLF00004710']
        self.assertIsNone(r['income']['level'])
        branches = r['eligibility_extraction']['alternatives']
        self.assertEqual(len(branches), 4)
        self.assertEqual(branches[-1]['conditions']['income']['level'], {'operator': 'gt', 'value': 150, 'unit': 'percent'})

    def test_newlywed_and_multichild_income_thresholds_remain_separate(self):
        r = self.by_id['494000000126']
        self.assertIsNone(r['income']['level'])
        values = [a['conditions']['income']['level']['value'] for a in r['eligibility_extraction']['alternatives']]
        self.assertEqual(values, [85000000, 100000000])

    def test_excluded_beneficiaries_are_not_positive_protection_categories(self):
        r = self.by_id['WLF00005395']
        self.assertEqual(r['special_protection']['categories'], [])
        self.assertIn('타사업 장례지원대상', r['existing_support_exclusion']['text'])

    def test_overlap_exclusion_is_preserved(self):
        self.assertEqual(self.by_id['494000000184']['existing_support_exclusion']['text'], '대봉감, 수산물, 절임배추 등 타 보조사업과 중복금지')

    def test_optional_farm_income_proof_is_not_farming_requirement(self):
        self.assertIsNone(self.by_id['587500000001']['farming']['required'])
        self.assertIsNone(self.by_id['494000000136']['farming']['required'])

    def test_crop_grower_explicitly_requires_farming(self):
        for identity in ('494000000103', '494000000108', '494000000267'):
            self.assertIs(self.by_id[identity]['farming']['required'], True)

    def test_forestry_and_fishery_do_not_imply_non_farming(self):
        for identity in ('494000000155', '494000000168'):
            self.assertIsNone(self.by_id[identity]['farming']['required'])

    def test_school_counts_are_not_ages_or_household_sizes(self):
        for identity in ('494000000277', '494000000282', '494000000283'):
            r = self.by_id[identity]
            self.assertEqual(r['age'], {'min': None, 'max': None})
            self.assertIsNone(r['household']['size_min'])

    def test_employer_headcount_is_not_household_size(self):
        r = self.by_id['494000000237']
        self.assertIsNone(r['age']['min'])
        self.assertIsNone(r['household']['size_min'])
        self.assertEqual(r['eligibility_extraction']['context']['company_employee_count'], {'min': 5, 'max': 299})

    def test_prospective_movers_not_filtered_out_as_nonresidents(self):
        self.assertIsNone(self.by_id['494000000234']['residency']['region'])
        self.assertIsNone(self.by_id['494000000138']['residency']['region'])

    def test_region_typo_is_not_silently_corrected(self):
        r = self.by_id['494000000197']
        self.assertIsNone(r['residency']['region'])
        self.assertEqual(r['eligibility_extraction']['context']['source_region_typo_candidate'], '영안군')

    def test_changed_source_rejects_old_curated_values(self):
        row = copy.deepcopy(next(r for r in self.data['records'] if r['external_id'] == 'WLF00006687'))
        row['eligibility_summary'] = '신청 나이와 거주기간은 별도 확인'
        row['selection_criteria'] = None
        result = e.structure_record(row, '영암군', self.rules)
        self.assertFalse(result['eligibility_extraction']['source_rule_applied'])
        self.assertTrue(result['eligibility_extraction']['review_required'])
        self.assertIsNone(result['age']['min'])
        self.assertIsNone(result['residency']['min_years'])

    def test_title_alone_does_not_supply_conditions(self):
        row = {'source':'test','external_id':'x','title':'영암군 65세 이상 농업인 지원','eligibility_summary':None,'selection_criteria':None}
        result = e.structure_record(row, '영암군', {'records':{}})
        self.assertEqual({f: result[f] for f in e.FIELDS}, e.blank_conditions())
        self.assertTrue(result['eligibility_extraction']['review_required'])

    def test_new_explicit_nonfarmer_condition_can_be_false(self):
        row = {'source':'test','external_id':'x','eligibility_summary':'만 20세 이상 비농업인','selection_criteria':None}
        result = e.structure_record(row, '영암군', {'records':{}})
        self.assertIs(result['farming']['required'], False)
        self.assertEqual(result['age']['min'], 20)

    def test_sample_and_incomplete_inputs_rejected(self):
        for patch in ({'sample_limit_per_source':3}, {'complete':False}):
            candidate = dict(self.data, **patch)
            with self.assertRaises(e.StructureError):
                e.transform(candidate, self.rules)

    def test_output_path_cannot_touch_app(self):
        with self.assertRaises(e.StructureError):
            e.safe_output(e.SCRIPT_DIR.parent / 'app/data.json')

    def test_output_path_cannot_overwrite_input(self):
        with tempfile.TemporaryDirectory(dir=e.SCRIPT_DIR) as folder:
            source = Path(folder) / 'input.json'
            source.write_text('{}', encoding='utf-8')
            self.assertEqual(e.main(['--input',str(source),'--output',str(source)]), 2)
            self.assertEqual(source.read_text(), '{}')

    def test_input_object_is_not_mutated(self):
        before = copy.deepcopy(self.data)
        e.transform(self.data, self.rules, generated_at='TEST')
        self.assertEqual(self.data, before)


if __name__ == '__main__':
    unittest.main()
