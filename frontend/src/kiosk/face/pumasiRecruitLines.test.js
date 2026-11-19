import { describe, expect, it } from 'vitest';
import { pumasiRecruitLines } from './pumasiDetail';

// 11/19 내 품앗이(E-10) 「내가 모집한 일」 카드 → 상세 팝업 줄
describe('pumasiRecruitLines', () => {
  const detail = {
    task: '고추 따기',
    work_date: '2026-11-22',
    time_slot: 'MORNING',
    place: '마을회관 앞',
    headcount: 5,
    applied_count: 1,
    equipment: '장갑',
    status: { code: 'RECRUITING', label: '모집 중' },
  };

  it('상태 줄은 모집 상태를 쓰고, 모집 중이면 진한 색(past=false)', () => {
    const status = pumasiRecruitLines(detail).find((line) => line.key === 'status');
    expect(status).toEqual({ key: 'status', label: '상태', value: '모집 중', past: false });
  });

  it('완료된 모집은 회색(past=true)', () => {
    const status = pumasiRecruitLines({ ...detail, status: { code: 'COMPLETED', label: '완료' } })
      .find((line) => line.key === 'status');
    expect(status.past).toBe(true);
  });

  it('내 지원 상태(my_application_status)가 와도 상태 줄은 하나만', () => {
    const lines = pumasiRecruitLines({ ...detail, my_application_status: { code: 'APPLIED', label: '지원 완료' } });
    expect(lines.filter((line) => line.key === 'status')).toHaveLength(1);
    expect(lines.find((line) => line.key === 'status').value).toBe('모집 중');
  });

  it('날짜·장소·인원·준비물 줄은 그대로', () => {
    const keys = pumasiRecruitLines(detail).map((line) => line.key);
    expect(keys).toEqual(expect.arrayContaining(['date', 'place', 'people', 'gear', 'status']));
  });
});
