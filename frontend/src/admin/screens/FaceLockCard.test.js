// src/admin/screens/FaceLockCard.test.js
// 단말 표시 이름 — BE 11/02 install_location(설치 장소)을 이름처럼 쓰고, 비어 있으면 마을 이름으로
import { describe, expect, it } from 'vitest';
import { deviceLabel } from './FaceLockCard';

const ID = '10000000-0000-4000-8000-000000000001';

describe('deviceLabel', () => {
  it('설치 장소가 있으면 설치 장소 + 끝 4자리', () => {
    expect(deviceLabel({ device_id: ID, village_name: '가상마을', install_location: '가상마을 경로당' }))
      .toBe('가상마을 경로당 키오스크 ·0001');
  });
  it('설치 장소가 없거나 빈 글자면 마을 이름으로', () => {
    expect(deviceLabel({ device_id: ID, village_name: '가상마을', install_location: null })).toBe('가상마을 키오스크 ·0001');
    expect(deviceLabel({ device_id: ID, village_name: '가상마을', install_location: '  ' })).toBe('가상마을 키오스크 ·0001');
  });
  it('마을 이름도 없으면 「마을 미상」', () => {
    expect(deviceLabel({ device_id: ID })).toBe('마을 미상 키오스크 ·0001');
  });
});
