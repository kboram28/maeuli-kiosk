import PhotoShell from './PhotoShell';

// 화면 번호로 배경 사진을 고른다. 공지·복지는 마을공지, 품앗이·공동구매는 각 시안.
function sceneOf(screen) {
  const code = String(screen || '');
  if (code.startsWith('E-')) return 'help';
  if (code.startsWith('D-')) return 'market';
  if (code.startsWith('C-') || code.startsWith('W-')) return 'notice';
  return undefined;
}

// 마을소식 시안(RUN050~064) 바깥 틀. 가운데 카드만 화면이 넘긴다.
export default function NoticeShell({
  screen,
  fontSizeMode,
  onToggleFontSize,
  title,
  guide,
  note,
  noteInset = false,
  shiftWelcome = false,
  tone = 'board',
  feed = false,
  overlay = null,
  children,
}) {
  return (
    <PhotoShell
      scene={sceneOf(screen)}
      screen={screen}
      title={title}
      guide={guide}
      note={note}
      noteInset={noteInset}
      shiftWelcome={shiftWelcome}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <div className={`photo-notice photo-notice--${tone}${feed ? ' is-feed' : ''}`}>
        {children}
      </div>
      {overlay}
    </PhotoShell>
  );
}
