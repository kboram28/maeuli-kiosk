import { useEffect, useRef, useState } from 'react';

/*
 * 품앗이 모집 — 고르기 팝업 (Figma RUN078 할 일 · RUN080 장소 · RUN082 준비물)
 * ─────────────────────────────────────────────────────────────
 * 규격 (1080×1920 기준)
 *  - 뒤 가림막: 0,0 · 1080×1640 · #244f28 44% · 배경 블러 32 (AI 상태·하단 메뉴는 가리지 않음)
 *  - 팝업: 64,500 · 952×1096 · 흰색 · 라운드 40 · 테두리 3 #064b57 · 그림자 0 8 20 #064b57 22%
 *  - 제목 96,540 · 56 Bold / 목록 96,652 · 840×680 (스크롤, 오른쪽 24 띄워 16 스크롤바)
 *  - 항목 840×112 · 라운드 20 · 사이 12 · 글 44 Bold
 *  - 안내 96,1356 · 40 Bold / 버튼 96,1436 · 888×128
 *
 * 한 개 고르기(multi=false): 누르면 바로 정하고 닫힌다. 고른 줄은 진한 바탕 + ✓
 * 여러 개 고르기(multi=true): 체크상자를 켜고 끈 뒤 「선택 완료」로 정한다.
 * 「직접 입력하기」는 팝업을 닫고 입력칸을 연다 (onDirect).
 */
export default function RecruitPickPopup({
  title,
  note,
  options,
  selected,
  multi = false,
  onPick,
  onDirect,
  onClose,
}) {
  // 여러 개 고르기는 「선택 완료」 전까지 팝업 안에서만 들고 있는다
  const [checked, setChecked] = useState(() => (multi ? splitList(selected) : []));
  const listRef = useRef(null);

  // 이미 고른 항목이 목록 아래쪽이면 보이도록 내려 준다
  useEffect(() => {
    const row = listRef.current?.querySelector('.is-selected');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }, []);

  const toggle = (option) => {
    setChecked((current) => (
      current.includes(option) ? current.filter((item) => item !== option) : [...current, option]
    ));
  };

  return (
    // 가림막을 누르면 아무것도 바꾸지 않고 닫는다
    <div className="recruit-popup-scrim" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="recruit-popup" role="dialog" aria-modal="true" aria-label={title} data-geometry-lock>
        <p className="recruit-popup-title">{title}</p>

        <ul className="recruit-popup-list" ref={listRef} role="listbox" aria-multiselectable={multi || undefined}>
          {options.map((option) => {
            const isOn = multi ? checked.includes(option) : option === selected;
            return (
              <li key={option}>
                <button
                  type="button"
                  role="option"
                  aria-selected={isOn}
                  className={`recruit-popup-item${multi ? ' is-multi' : ''}${isOn ? ' is-selected' : ''}`}
                  onClick={() => (multi ? toggle(option) : onPick(option))}
                >
                  {/* 여러 개 고르기: 왼쪽 56×56 체크상자 */}
                  {multi ? <span className="recruit-popup-box" aria-hidden="true">{isOn ? '✓' : ''}</span> : null}
                  <span className="recruit-popup-label">{option}{!multi && isOn ? '  ✓' : ''}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <p className="recruit-popup-note">{note}</p>

        {multi ? (
          // RUN082: 직접 입력하기(연한) + 선택 완료(진한) 432 + 24 + 432
          <div className="recruit-popup-actions is-two">
            <button type="button" className="recruit-popup-btn is-light" onClick={onDirect}>직접 입력하기</button>
            <button type="button" className="recruit-popup-btn" onClick={() => onPick(checked.join(', '))}>선택 완료</button>
          </div>
        ) : (
          <div className="recruit-popup-actions">
            <button type="button" className="recruit-popup-btn" onClick={onDirect}>직접 입력하기</button>
          </div>
        )}
      </div>
    </div>
  );
}

// "장갑, 모자" → ['장갑', '모자'] ('없음'·빈 값은 고른 것 없음)
function splitList(value) {
  if (!value || value === '없음') return [];
  return String(value).split(',').map((item) => item.trim()).filter(Boolean);
}

/*
 * RUN081 시간 정하기 팝업 — 시작·끝 시각을 오전/오후 + 시·분 ▲▼로 맞춘다.
 * 서버는 시간대 코드(MORNING·AFTERNOON·ALL_DAY)만 받으므로,
 * 「이 시간으로 선택」을 누르면 고른 범위에 맞는 시간대 코드로 바꿔 onPick 에 넘긴다.
 *  - 끝이 낮 12시 이하 → 오전 / 시작이 낮 12시 이후 → 오후 / 그 밖 → 하루
 */
const SLOT_RANGE = {
  MORNING: [7 * 60, 12 * 60],
  AFTERNOON: [13 * 60, 17 * 60],
  ALL_DAY: [7 * 60, 17 * 60],
};

function toParts(minutes) {
  const h24 = Math.floor(minutes / 60) % 24;
  return { pm: h24 >= 12, hour: h24 % 12 === 0 ? 12 : h24 % 12, minute: minutes % 60 };
}

function toMinutes({ pm, hour, minute }) {
  const h24 = (hour % 12) + (pm ? 12 : 0);
  return h24 * 60 + minute;
}

function slotFor(start, end) {
  if (end <= 12 * 60) return 'MORNING';
  if (start >= 12 * 60) return 'AFTERNOON';
  return 'ALL_DAY';
}

const pad = (n) => String(n).padStart(2, '0');
const label = ({ pm, hour, minute }) => `${pm ? '오후' : '오전'} ${hour}:${pad(minute)}`;

function TimeColumn({ title, value, onChange }) {
  // 시는 1~12 순환, 분은 10분 단위 순환
  const stepHour = (d) => onChange({ ...value, hour: ((value.hour - 1 + d + 12) % 12) + 1 });
  const stepMinute = (d) => onChange({ ...value, minute: (value.minute + d * 10 + 60) % 60 });
  return (
    <div className="recruit-time-box">
      <p className="recruit-time-box-title">{title}</p>
      <div className="recruit-ampm">
        <button type="button" className={!value.pm ? 'is-on' : ''} aria-pressed={!value.pm} onClick={() => onChange({ ...value, pm: false })}>오전</button>
        <button type="button" className={value.pm ? 'is-on' : ''} aria-pressed={value.pm} onClick={() => onChange({ ...value, pm: true })}>오후</button>
      </div>
      <div className="recruit-clock">
        <div className="recruit-spin">
          <button type="button" aria-label={`${title} 시 올리기`} onClick={() => stepHour(1)}>▲</button>
          <span>{pad(value.hour)}</span>
          <button type="button" aria-label={`${title} 시 내리기`} onClick={() => stepHour(-1)}>▼</button>
        </div>
        <span className="recruit-clock-colon" aria-hidden="true">:</span>
        <div className="recruit-spin">
          <button type="button" aria-label={`${title} 분 올리기`} onClick={() => stepMinute(1)}>▲</button>
          <span>{pad(value.minute)}</span>
          <button type="button" aria-label={`${title} 분 내리기`} onClick={() => stepMinute(-1)}>▼</button>
        </div>
      </div>
      <p className="recruit-time-box-note">시각을 위·아래로 조절</p>
    </div>
  );
}

export function RecruitTimePopup({ slot, onPick, onClose }) {
  const [range] = useState(() => SLOT_RANGE[slot] || SLOT_RANGE.MORNING);
  const [start, setStart] = useState(() => toParts(range[0]));
  const [end, setEnd] = useState(() => toParts(range[1]));
  const startMin = toMinutes(start);
  const endMin = toMinutes(end);
  const valid = endMin > startMin; // 끝이 시작보다 늦어야 한다

  return (
    <div className="recruit-popup-scrim" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="recruit-popup recruit-popup--time" role="dialog" aria-modal="true" aria-label="시간을 정해주세요" data-geometry-lock>
        <p className="recruit-popup-title">시간을 정해주세요</p>
        {/* 고른 범위 미리보기 888×112 */}
        <p className={`recruit-time-range${valid ? '' : ' is-error'}`}>{label(start)}  ~  {label(end)}</p>
        <div className="recruit-time-boxes">
          <TimeColumn title="시작 시간" value={start} onChange={setStart} />
          <TimeColumn title="끝 시간" value={end} onChange={setEnd} />
        </div>
        <p className="recruit-popup-note">{valid ? '시작·끝 시간을 맞춘 뒤 선택해 주세요.' : '끝 시간은 시작 시간보다 늦어야 해요.'}</p>
        <div className="recruit-popup-actions">
          <button type="button" className="recruit-popup-btn" disabled={!valid} onClick={() => onPick(slotFor(startMin, endMin))}>
            이 시간으로 선택
          </button>
        </div>
      </div>
    </div>
  );
}
