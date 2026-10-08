// ★ 나중에 삭제 — src/demo/ · src/operator/ 폴더, main.jsx 의 VITE_DEMO 분기, App.jsx 의 DemoBridge 줄만 지우면 된다.
// ★ 조종 창에는 마이크를 붙이지 않는다. 키오스크 창이 직접 듣는다. (마이크 시험은 BE 의 /dev/mic-operator)
// 시연 조종 창. API를 부르지 않는다. 글자만 키오스크 창으로 보낸다.
// 로그인 토큰은 키오스크 탭에만 있어서, 여기서 서버를 부르면 비회원으로 처리된다.
import { useEffect, useState } from 'react';
import './operator.css';

const CHANNEL_NAME = 'maeuli-demo';
const ALIVE_GAP_MS = 5000;

// 시연 대본은 나중에 채운다. 버튼은 이 배열만 보면 된다.
const DEMO_PHRASES = [];

export default function OperatorPage() {
  const [text, setText] = useState('');
  const [link, setLink] = useState('wait');
  const [reply, setReply] = useState('아직 답이 없어요');
  const [screen, setScreen] = useState('');
  const [ended, setEnded] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [results, setResults] = useState([]);

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    const started = Date.now();
    let lastAlive = 0;
    // 5초 넘게 살아 있음 신호가 없으면 연결이 끊긴 것이다.
    const mark = () => {
      const since = lastAlive || started;
      if (Date.now() - since > ALIVE_GAP_MS) setLink('off');
      else setLink(lastAlive ? 'on' : 'wait');
    };
    mark();
    const timer = window.setInterval(mark, 1000);
    channel.onmessage = (event) => {
      const message = event.data || {};
      if (message.type === 'alive') {
        lastAlive = Date.now();
        setLink('on');
      }
      if (message.type === 'reply') {
        setReply(message.text || '');
        setScreen(message.screen || '');
        setEnded(false);
        setBusyText('');
      }
      if (message.type === 'busy') {
        setBusyText(message.text || '');
      }
      if (message.type === 'result') {
        setResults((prev) => [...prev, message].slice(-3));
      }
      if (message.type === 'ended') {
        setEnded(true);
      }
    };
    return () => {
      window.clearInterval(timer);
      channel.close();
    };
  }, []);

  const send = (payload) => {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage(payload);
    channel.close();
  };

  const sendPrompt = (value) => {
    const next = String(value || '').trim();
    if (!next) return;
    send({ type: 'prompt', text: next });
    setText('');
  };

  const statusText = link === 'on' ? '연결됨' : link === 'off' ? '키오스크 창 연결 안 됨' : '연결 확인 중';

  return (
    <div className="operator-page">
      <h1>시연 조종 창</h1>
      <p className={`operator-status${link === 'on' ? ' is-on' : ''}${link === 'off' ? ' is-off' : ''}`}>{statusText}</p>
      <form
        className="operator-form"
        onSubmit={(event) => {
          event.preventDefault();
          sendPrompt(text);
        }}
      >
        <input
          value={text}
          placeholder="키오스크에 보낼 말"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit">보내기</button>
      </form>
      {/* 앞 답을 읽는 중이면 입력칸 아래에 알려 준다. */}
      {busyText ? <p className="operator-busy">{busyText}</p> : null}
      {/* 시험용. 키오스크 화면에는 안 나오고, 최근 응답 3개만 보여 준다. */}
      {results.length ? (
        <ul className="operator-results">
          {results.map((row, index) => (
            <li key={`${row.action}-${row.screen}-${index}`} className={row.unknown ? 'is-unknown' : ''}>
              {`${row.action || '—'} · ${row.screen || '—'} → ${row.moved || '—'}`}
            </li>
          ))}
        </ul>
      ) : null}
      {DEMO_PHRASES.length ? (
        <div className="operator-phrases">
          {DEMO_PHRASES.map((phrase) => (
            <button key={phrase} type="button" onClick={() => sendPrompt(phrase)}>{phrase}</button>
          ))}
        </div>
      ) : null}
      <div className="operator-actions">
        <button type="button" onClick={() => send({ type: 'presence' })}>사람 앉음</button>
        <button type="button" onClick={() => send({ type: 'stopAudio' })}>소리 멈춤</button>
        <button type="button" onClick={() => send({ type: 'reset' })}>처음으로</button>
      </div>
      <div className="operator-reply">
        <div>마지막 답</div>
        <div>{reply}</div>
        <div>이동 화면 {screen || '—'}</div>
        {ended ? <div>종료됨</div> : null}
      </div>
    </div>
  );
}
