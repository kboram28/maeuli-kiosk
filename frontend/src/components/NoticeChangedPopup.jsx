import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

/*
 * 공지 알림 팝업 — RUN059(내용이 바뀌었어요) · RUN060(지금은 볼 수 없는 공지예요) 공통 모양
 * 화면 전체 검정 18% 음영 · 64,700 · 952 폭 흰 카드 · 제목 48 · 설명 40 · 버튼 872×110
 */
export function NoticeAlert({ title, lines, actions }) {
  return (
    <div className="nt-alert-layer" role="presentation">
      <div className="nt-alert" data-allow-idle role="dialog" aria-modal="true" aria-label={title}>
        <AccessibleText className="nt-alert-title">{title}</AccessibleText>
        <AccessibleText className="nt-alert-desc">{lines.join('\n')}</AccessibleText>
        {actions.map((action) => (
          <HelpPress key={action.label} className="nt-btn" label={action.label} disabled={action.disabled} onActivate={action.onActivate} />
        ))}
      </div>
    </div>
  );
}

// S-05d (ST-4). 고른 공지보다 새 버전이 있을 때(서버 changed=true) 뜬다. 오류가 아니다.
export default function NoticeChangedPopup({ open, busy, onList, onReload }) {
  useSpokenLines(open && !busy, [
    '내용이 바뀌었어요',
    '보시는 사이 공지 내용이 새로 바뀌었어요.',
    '새 내용을 다시 보여 드릴게요.',
  ]);

  if (!open) return null;

  return (
    <NoticeAlert
      title="내용이 바뀌었어요"
      lines={['보시는 사이 공지 내용이 새로 바뀌었어요.', '새 내용을 다시 보여 드릴게요']}
      actions={[
        { label: '목록으로', disabled: busy, onActivate: onList },
        { label: '새 내용 보기', disabled: busy, onActivate: onReload },
      ]}
    />
  );
}
