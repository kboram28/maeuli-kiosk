# ============================================================
# [백엔드 추가] 개발용 마이크 테스트 페이지
#   GET /dev/mic-test   노트북 마이크로 녹음 -> STT -> (원하면) AI 챗까지 한 번에 확인
# 운영에는 안 쓴다. 프론트 마이크 연동 전에, STT 파이프라인이 실제로 되는지 로컬에서
# 빠르게 확인하려고 만든 개발자 도구. 같은 origin(localhost:8000)에서 열어서 CORS 신경 안 써도 됨.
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
  <p>노트북/이어폰 마이크로 녹음해서 STT(whisper-small)로 바로 확인합니다.</p>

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
