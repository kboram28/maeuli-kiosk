// 품앗이 모집 6단계 — 한 화면에 질문 하나 (11/09 결정 · Figma 3120:23391)
// 화면 번호·받는 칸의 원본은 이 파일 하나다. AI 서버 PUMASI_STEP_FIELDS(app/api/ai.py)와 같아야 한다.
//  · 지금 번호(E-02·E-03·E-03a)는 그대로 두고 E-02d·E-03p·E-03e 를 더했다 (옛 주소·AI 이동이 덜 깨지게)
export const RECRUIT_STEPS = [
  { step: 1, screen: 'E-02', field: 'task', label: '할 일' },
  { step: 2, screen: 'E-02d', field: 'workDate', label: '날짜' },
  { step: 3, screen: 'E-03', field: 'startTime', label: '시간' }, // 시작·끝 시간 (11/09 버튼 삭제)
  { step: 4, screen: 'E-03p', field: 'place', label: '장소' },
  { step: 5, screen: 'E-03a', field: 'headcount', label: '인원' },
  { step: 6, screen: 'E-03e', field: 'equipment', label: '준비물' },
];

// 입력 단계 화면 번호 (확인 E-04 는 뺀다)
export const RECRUIT_STEP_SCREENS = RECRUIT_STEPS.map((row) => row.screen);

// 단계 번호(1~6) → 화면 번호
export function recruitStepScreen(step) {
  return RECRUIT_STEPS.find((row) => row.step === step)?.screen || 'E-02';
}

// 화면 번호 → 단계 번호(1~6). 입력 단계가 아니면 null
export function recruitScreenStep(screen) {
  return RECRUIT_STEPS.find((row) => row.screen === screen)?.step ?? null;
}

// [뒤로] 목적지 — 입력 단계 안에서 한 단계씩. E-04 확인은 「다시 고치기」와 같은 곳(E-02, PM 11/06 지시)
export const RECRUIT_BACK = {
  ...Object.fromEntries(RECRUIT_STEPS.slice(1).map((row, index) => [row.screen, RECRUIT_STEPS[index].screen])),
  'E-04': 'E-02',
};
