import { describe, expect, it } from 'vitest';
import { myInfoBackTarget, PANEL_PARENT } from './myInfoNav';

describe('PANEL_PARENT', () => {
  it('내 정보 안쪽 화면은 표의 한 칸 앞으로 간다', () => {
    expect(PANEL_PARENT.edit).toBe('hub');
    expect(PANEL_PARENT.face).toBe('edit');
    expect(PANEL_PARENT.editList).toBe('edit');
    expect(PANEL_PARENT.profile).toBe('editList');
    expect(PANEL_PARENT.help).toBe('editList');
    expect(PANEL_PARENT.welfare).toBe('hub');
    expect(PANEL_PARENT.history).toBe('hub');
    expect(PANEL_PARENT.visit).toBe('history');
  });

  it('고르는 화면은 표에 없어서 키오스크 뒤로가 나간다', () => {
    expect(myInfoBackTarget('hub')).toBeNull();
    expect(PANEL_PARENT.hub).toBeUndefined();
  });

  it('신청 내역은 도움 기록에서 들어왔으면 그곳으로 돌아간다', () => {
    expect(myInfoBackTarget('history', 'help')).toBe('help');
    expect(myInfoBackTarget('history', 'hub')).toBe('hub');
    expect(myInfoBackTarget('history')).toBe('hub');
  });
});
