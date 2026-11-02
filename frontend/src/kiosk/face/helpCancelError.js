const TITLES = {
  processed: '이미 처리된 일이에요',
  deadline: '취소 마감이 지났어요',
  version: '그사이 내용이 바뀌었어요',
  failed: '신청을 취소하지 못했어요',
};

const GUIDES = {
  processed: '완료된 내용을 다시 처리할 수 없어요.',
  deadline: '작업일 전날 저녁 6시가 지났어요.',
  version: '목록을 다시 확인한 뒤 취소해 주세요.',
  failed: '잠시 뒤 다시 눌러 주세요.',
};

// 왜: 내 품앗이와 신청 내역이 같은 취소 실패 문구를 쓰게 한곳으로 모은다.
export function helpCancelErrorView(error) {
  if (!error || error.code === 'SESSION_INVALID') return null;
  const kind = error.code === 'HELP_DEADLINE_PASSED'
    ? 'deadline'
    : error.code === 'ALREADY_PROCESSED'
      ? 'processed'
      : error.code === 'VERSION_CONFLICT'
        ? 'version'
        : 'failed';
  return {
    kind,
    title: TITLES[kind],
    guide: error.sentences?.[0] || GUIDES[kind],
  };
}
