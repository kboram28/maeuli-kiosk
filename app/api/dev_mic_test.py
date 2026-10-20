# ============================================================
# [백엔드 추가] 개발용 마이크 테스트 페이지
#   GET /dev/mic-test       노트북 마이크로 녹음 -> STT -> (원하면) AI 챗까지 한 번에 확인
#   GET /dev/mic-operator   /operator 와 같은 방식(BroadcastChannel)으로 실제 키오스크 창에
#                           음성을 그대로 전달하는 조종 창. 프론트에 마이크 버튼이 아직 없어도
#                           이 창으로 실제 화면 이동·TTS까지 확인할 수 있다.
# 운영에는 안 쓴다. 프론트 마이크 연동 전에, 실제 파이프라인이 되는지 빠르게 확인하려는 개발자 도구.
# 같은 origin(http://<서버 주소>)에서 열어야 /operator 창과 BroadcastChannel로 통신된다.
# ============================================================
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter(tags=["dev"])

_PAGE = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>마이크 테스트 (개발용)</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 640px; margin: 40px auto; padding: 0 16px; }
  button { font-size: 18px; padding: 12px 20px; margin-right: 8px; cursor: pointer; }
  #record.recording { background: #e11d48; color: white; }
  #log { white-space: pre-wrap; background: #f5f5f5; border-radius: 8px; padding: 12px; margin-top: 16px; min-height: 120px; }
  .row { margin-top: 12px; }
  label { display: block; margin-top: 8px; }
</style>
</head>
<body>
  <h1>마이크 테스트 (개발용)</h1>
  <p>노트북/이어폰 마이크로 녹음해서 STT(whisper-large-v3-turbo)로 바로 확인합니다.</p> <!-- [AI 수정] 261016 -->

  <div class="row">
    <button id="record">녹음 시작</button>
    <button id="sendChat" disabled>이 텍스트로 AI에게 물어보기</button>
  </div>

  <label><input type="checkbox" id="withTts" checked> AI 답변 음성도 듣기</label>

  <div id="log">여기에 결과가 나와요.</div>
  <audio id="player" controls style="display:none; margin-top:12px; width:100%;"></audio>

<script>
let mediaRecorder, chunks = [];
let lastText = '';
const logEl = document.getElementById('log');
const recordBtn = document.getElementById('record');
const chatBtn = document.getElementById('sendChat');
const player = document.getElementById('player');

function log(msg) {
  logEl.textContent = msg;
}

recordBtn.onclick = async () => {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    return;
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  chunks = [];
  mediaRecorder = new MediaRecorder(stream);
  mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
  mediaRecorder.onstop = async () => {
    recordBtn.textContent = '녹음 시작';
    recordBtn.classList.remove('recording');
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: 'audio/webm' });
    log('인식 중...');
    const form = new FormData();
    form.append('audio', blob, 'mic.webm');
    try {
      const res = await fetch('/api/stt', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        log('오류: ' + (data.message || res.status));
        return;
      }
      lastText = data.text;
      log('인식된 문장:\\n' + data.text);
      chatBtn.disabled = false;
    } catch (err) {
      log('오류: ' + err);
    }
  };
  mediaRecorder.start();
  recordBtn.textContent = '녹음 중지';
  recordBtn.classList.add('recording');
};

chatBtn.onclick = async () => {
  if (!lastText) return;
  log('AI 응답 기다리는 중...');
  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: lastText, tts: document.getElementById('withTts').checked }),
    });
    const data = await res.json();
    log('인식된 문장:\\n' + lastText + '\\n\\nAI 응답:\\n' + data.response + '\\n\\n(action=' + data.action + ', screen=' + data.screen + ')');
    if (data.audio && data.audio.url) {
      player.src = data.audio.url;
      player.style.display = 'block';
      player.play().catch(() => {});
    }
  } catch (err) {
    log('오류: ' + err);
  }
};
</script>
</body>
</html>"""


@router.get("/dev/mic-test", response_class=HTMLResponse, include_in_schema=False)
def mic_test_page():
    return _PAGE


# [백엔드 추가] 260930 — /operator 와 똑같이 BroadcastChannel('maeuli-demo')로 실제 키오스크
# 창에 말을 전달하는 조종 창. 프론트에 마이크 버튼이 아직 없어도 실제 화면 이동을 확인할 수 있다.
_OPERATOR_PAGE = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>마이크 조종 창 (개발용)</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 640px; margin: 40px auto; padding: 0 16px; }
  button { font-size: 18px; padding: 14px 24px; cursor: pointer; }
  #record.recording { background: #e11d48; color: white; }
  #status { margin: 12px 0; font-weight: bold; }
  #status.on { color: #16a34a; }
  #status.off { color: #dc2626; }
  #log { white-space: pre-wrap; background: #f5f5f5; border-radius: 8px; padding: 12px; margin-top: 16px; min-height: 160px; }
  p.note { color: #666; font-size: 14px; }
</style>
</head>
<body>
  <h1>마이크 조종 창 (개발용)</h1>
  <p class="note">/operator와 같은 방식으로, 실제 키오스크 창에 마이크로 말을 전달합니다.
  이 창과 키오스크 창을 <b>같은 주소(같은 서버)</b>에서 각각 열어 두세요.</p>

  <div id="status">연결 확인 중</div>
  <button id="record">녹음 시작</button>

  <div id="log">여기에 마지막 인식 결과와 키오스크 응답이 나와요.</div>

<script>
const CHANNEL_NAME = 'maeuli-demo';
const channel = new BroadcastChannel(CHANNEL_NAME);
let lastAlive = 0;

const statusEl = document.getElementById('status');
const logEl = document.getElementById('log');
const recordBtn = document.getElementById('record');
let mediaRecorder, chunks = [];

function mark() {
  const on = Date.now() - lastAlive < 5000;
  statusEl.textContent = on ? '키오스크 창 연결됨' : '키오스크 창 연결 안 됨 (같은 주소에서 키오스크 창을 열어 두세요)';
  statusEl.className = on ? 'on' : 'off';
}
setInterval(mark, 1000);
mark();

channel.onmessage = (event) => {
  const msg = event.data || {};
  if (msg.type === 'alive') { lastAlive = Date.now(); mark(); }
  if (msg.type === 'reply') {
    logEl.textContent = '키오스크 응답:\\n' + msg.text + '\\n\\n(이동 화면: ' + (msg.screen || '—') + ')';
  }
};

recordBtn.onclick = async () => {
  try {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      return;
    }
    // [백엔드 추가] 260930 — 왜 안 되는지 화면에 바로 보이게 진단 정보부터 찍는다.
    logEl.textContent = '확인 중...\\n' +
      'origin: ' + location.origin + '\\n' +
      'isSecureContext: ' + window.isSecureContext + '\\n' +
      'mediaDevices 있음: ' + Boolean(navigator.mediaDevices);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      logEl.textContent += '\\n\\n이 브라우저/주소에서는 마이크 API 자체를 막고 있어요' +
        '(HTTPS나 localhost가 아니면 보안상 막힘). chrome://flags 예외 설정이 이 창에는' +
        ' 적용 안 됐거나, 크롬을 완전히 재시작 안 하신 걸 수 있어요.';
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    logEl.textContent = '마이크 연결됨. 녹음 중...';
    chunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
    mediaRecorder.onstop = async () => {
      recordBtn.textContent = '녹음 시작';
      recordBtn.classList.remove('recording');
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'audio/webm' });
      logEl.textContent = '인식 중...';
      const form = new FormData();
      form.append('audio', blob, 'mic.webm');
      try {
        const res = await fetch('/api/stt', { method: 'POST', body: form });
        const data = await res.json();
        if (!res.ok) {
          logEl.textContent = '인식 오류: ' + (data.message || res.status);
          return;
        }
        logEl.textContent = '인식된 문장:\\n' + data.text + '\\n\\n키오스크로 보내는 중...';
        channel.postMessage({ type: 'prompt', text: data.text });
      } catch (err) {
        logEl.textContent = '오류: ' + err;
      }
    };
    mediaRecorder.start();
    recordBtn.textContent = '녹음 중지';
    recordBtn.classList.add('recording');
  } catch (err) {
    // getUserMedia 가 거절되면(권한 거부, 장치 없음 등) 여기로 온다.
    logEl.textContent = '마이크를 열지 못했어요.\\n이름: ' + err.name + '\\n메시지: ' + err.message;
  }
};
</script>
</body>
</html>"""


@router.get("/dev/mic-operator", response_class=HTMLResponse, include_in_schema=False)
def mic_operator_page():
    return _OPERATOR_PAGE
