import { describe, expect, it } from 'vitest';
import { sameReportSaved } from './reportSaved';

const results = [
  { application_id: 'AP-1', attended: true },
  { application_id: 'AP-2', attended: false },
];

describe('sameReportSaved', () => {
  it('실서버 모양 저장됨 → true', () => {
    expect(sameReportSaved({
      request: { status: { code: 'COMPLETED' } },
      applicants: [
        { application_id: 'AP-1', status: { code: 'ATTENDED' } },
        { application_id: 'AP-2', status: { code: 'NO_SHOW' } },
      ],
    }, results)).toBe(true);
  });

  it('실서버 모양 참석 다름 → false', () => {
    expect(sameReportSaved({
      request: { status: { code: 'COMPLETED' } },
      applicants: [
        { application_id: 'AP-1', status: { code: 'NO_SHOW' } },
        { application_id: 'AP-2', status: { code: 'NO_SHOW' } },
      ],
    }, results)).toBe(false);
  });

  it('목 모양 저장됨 → true', () => {
    expect(sameReportSaved({
      status: { code: 'COMPLETED' },
      applicants: [
        { application_id: 'AP-1', attended: true },
        { application_id: 'AP-2', attended: false },
      ],
    }, results)).toBe(true);
  });

  it('상태 COMPLETED 아님 → false', () => {
    expect(sameReportSaved({
      request: { status: { code: 'OPEN' } },
      status: { code: 'OPEN' },
      applicants: [
        { application_id: 'AP-1', attended: true },
        { application_id: 'AP-2', attended: false },
      ],
    }, results)).toBe(false);
  });
});
