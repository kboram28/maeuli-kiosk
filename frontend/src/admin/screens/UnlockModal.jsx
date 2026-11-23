// src/admin/screens/UnlockModal.jsx
// ADM-06 잠금 해제 팝업 — 회원 상세·잠금 해제 요청 화면에서 함께 쓴다.
//   API-MBR-05 POST /api/admin/members/{id}/pin-resets { new_pin }
//   서버가 함께 처리: 실패 횟수 0 · 계정 잠금 해제 · 키오스크별 잠금 삭제 · 열린 해제 요청 RESOLVED
//   422 PIN_NOT_ALLOWED → 서버 문구 그대로 보여 주고 칸을 비운다
//   [잠금 해제]는 4칸이 다 차고 「통화로 확인했어요」를 체크해야 눌린다 (화면 쪽 안전장치, 서버 필드 아님)
import { useState } from 'react';
import { resetPin } from '../adminApi';
import { pinProblem } from '../adminFormat';
import { Button, Modal, PinInput } from '../AdminUi';

export default function UnlockModal({ memberId, memberName, locked = true, onClose, onDone }) {
  const [pin, setPin] = useState('');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    const problem = pinProblem(pin);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      await resetPin(memberId, pin);
      onDone?.();                    // 부른 쪽이 목록·상세를 다시 불러오고 토스트를 띄운다
    } catch (err) {
      setError(err.text);
      setPin('');                    // 거절된 번호는 지운다 (화면·기록 어디에도 다시 보이지 않게)
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`${memberName} 님 ${locked ? '잠금 해제' : '비밀번호 초기화'}`} onClose={busy ? undefined : onClose}>
      <p className="adm-muted">
        새 비밀번호 4자리를 정해 주세요. 저장하면 {locked ? '계정 잠금과 키오스크별 잠금이 모두 풀리고, ' : ''}실패 횟수는 0이 돼요.
      </p>
      <PinInput value={pin} onChange={(v) => { setPin(v); setError(''); }} autoFocus />
      <p className="adm-small adm-muted">1111·1234처럼 쉬운 번호나, 같은 마을·같은 생년월일 회원이 이미 쓰는 번호는 쓸 수 없어요.</p>
      {error && <p className="adm-error-line" role="alert">{error}</p>}
      <label className="adm-check">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>회원 본인과 통화해 확인했어요</span>
      </label>
      <div className="adm-modal__buttons">
        <Button tone="ghost" block onClick={onClose} disabled={busy}>취소</Button>
        <Button tone="danger" block onClick={submit} disabled={busy || pin.length !== 4 || !checked} data-log="ADM-06_잠금해제_버튼" /* [로그] 11/21 새 비밀번호는 안 남김 */>
          {busy ? '처리하는 중…' : (locked ? '잠금 해제' : '비밀번호 초기화')}
        </Button>
      </div>
    </Modal>
  );
}
