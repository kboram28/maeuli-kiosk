// src/admin/screens/MemberRegisterScreen.jsx
// ADM-08 회원 등록 · ADM-09 동명이인 확인
//   API-MBR-01 POST /api/admin/members { name, village_id, birth_date, gender?, phone, pin, confirmed } + Idempotency-Key
//   · 201 → 토스트 후 회원 상세로
//   · 409 DUPLICATE_REQUEST → 「이미 같은 분이 있어요」 팝업 (details.existing_id)
//       [다른 분이 맞아요, 등록] → confirmed:true 로 다시 보냄. 내용이 바뀌었으니 Idempotency-Key 도 새로 만든다
//   · 422 PIN_NOT_ALLOWED → 비밀번호 칸 오류
//   · phone: 필수(BE 261030, 글자 수 9~20). 빈칸이면 보내기 전에 막고, 서버가 phone 칸 오류를 주면 그 칸에 띄운다
//
// ★ 10/20 팀 결정: 신규 회원은 키오스크 셀프 가입이 기본. 이 화면은 대신 등록할 때만 쓴다.
import { useState } from 'react';
import { useAdmin } from '../adminContext';
import { getMember, registerMember } from '../adminApi';
import { newIdempotencyKey } from '../adminClient';
import { phoneProblem, pinProblem } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Banner, Button, Card, Field, Modal, PinInput } from '../AdminUi';

const EMPTY = { name: '', village_id: '', birth_date: '', gender: '', phone: '', pin: '' };

export default function MemberRegisterScreen() {
  const { villages, notify } = useAdmin();
  const [form, setForm] = useState({ ...EMPTY, village_id: villages[0]?.village_id ?? '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState(null);              // { existing } 동명이인 팝업
  const [key, setKey] = useState(newIdempotencyKey); // 화면을 열 때 1개. 재전송해도 중복 등록 안 됨

  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: null })); };

  /** 보내기 전 화면 검사 (최종 판정은 서버) */
  function check() {
    const e = {};
    if (!form.name.trim()) e.name = '이름을 넣어 주세요.';
    if (!form.village_id) e.village_id = '마을을 골라 주세요.';
    if (!form.birth_date) e.birth_date = '생년월일을 넣어 주세요.';
    const ph = phoneProblem(form.phone); if (ph) e.phone = ph;   // 전화번호 필수 (키오스크 로그인 = 전화번호 + 비밀번호)
    const p = pinProblem(form.pin); if (p) e.pin = p;
    setErrors(e);
    return !Object.keys(e).length;
  }

  async function submit(confirmed = false, useKey = key) {
    if (!check()) return;
    setBusy(true);
    try {
      const body = {
        name: form.name.trim(), village_id: form.village_id, birth_date: form.birth_date,
        gender: form.gender || null, phone: form.phone.trim(), pin: form.pin, confirmed,
      };
      const out = await registerMember(body, useKey);
      notify(`${body.name} 님을 등록했어요`);
      navigate(`/admin/members/${out.member_id}`);
    } catch (err) {
      if (err.code === 'DUPLICATE_REQUEST') {
        // 기존 회원 요약은 응답에 없어 existing_id 로 상세를 한 번 더 부른다 (실패해도 팝업은 연다)
        const existing = err.details?.existing_id
          ? await getMember(err.details.existing_id).catch(() => null) : null;
        setDup({ existingId: err.details?.existing_id, existing });
      } else if (err.code === 'PIN_NOT_ALLOWED') {
        setErrors((x) => ({ ...x, pin: err.text })); setForm((f) => ({ ...f, pin: '' }));
      } else if (err.fieldErrors.some((f) => f.field === 'phone')) {
        // 서버 형식 검사(422)에서 전화번호가 걸리면 그 칸에 안내
        setErrors((x) => ({ ...x, phone: '전화번호를 다시 확인해 주세요. (예: 010-1234-5678)' }));
      } else if (err.code === 'SCOPE_DENIED') {
        setErrors((x) => ({ ...x, village_id: err.text }));
      } else {
        setErrors((x) => ({ ...x, _form: err.text }));
      }
    } finally {
      setBusy(false);
    }
  }

  /** 동명이인이지만 다른 사람이 맞다 → confirmed:true + 새 키 */
  function confirmDifferent() {
    const fresh = newIdempotencyKey();
    setKey(fresh); setDup(null);
    submit(true, fresh);
  }

  return (
    <div className="adm-two">
      <Card title="새 회원 정보">
        <div className="adm-form">
          <div className="adm-row2">
            <Field label="이름" required error={errors.name}>
              <input className="adm-input" value={form.name} onChange={set('name')} />
            </Field>
            <Field label="마을" required error={errors.village_id} help="담당 마을만 고를 수 있어요">
              <select className="adm-input" value={form.village_id} onChange={set('village_id')}>
                {villages.map((v) => <option key={v.village_id} value={v.village_id}>{v.village_name}</option>)}
              </select>
            </Field>
          </div>
          <div className="adm-row2">
            <Field label="생년월일" required error={errors.birth_date}>
              <input className="adm-input" type="date" value={form.birth_date} onChange={set('birth_date')} />
            </Field>
            <Field label="성별">
              <select className="adm-input" value={form.gender} onChange={set('gender')}>
                <option value="">선택 안 함</option><option value="M">남</option><option value="F">여</option>
              </select>
            </Field>
          </div>
          <Field label="전화번호" required error={errors.phone}
            help="키오스크 로그인은 전화번호 + 비밀번호예요. 회원께 꼭 확인해 주세요.">
            <input className="adm-input" inputMode="tel" placeholder="010-0000-0000" value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label="비밀번호 4자리" required error={errors.pin} help="1111·1234 같은 쉬운 번호는 쓸 수 없어요. 회원께 꼭 알려 드리세요.">
            <PinInput value={form.pin} onChange={(v) => { setForm((f) => ({ ...f, pin: v })); setErrors((x) => ({ ...x, pin: null })); }} />
          </Field>
          {errors._form && <p className="adm-error-line" role="alert">{errors._form}</p>}
          <div className="adm-actions">
            <Button tone="ghost" onClick={() => navigate('/admin/members')}>취소</Button>
            <Button onClick={() => submit(false)} disabled={busy} data-log="ADM-08_등록하기_버튼" /* [로그] 11/21 */>{busy ? '등록하는 중…' : '등록하기'}</Button>
          </div>
        </div>
      </Card>
      <div className="adm-two__side">
        <Banner tone="info" title="주민 셀프 등록이 기본이에요">
          신규 회원은 키오스크에서 직접 가입해요(전화번호 필수, 가입 즉시 본인 확인). 이 화면은 키오스크 사용이 어려운 분을 대신 등록할 때만 써요.
        </Banner>
        <Banner tone="info" title="같은 마을·이름·생년월일 회원이 있으면">동명이인일 수 있어 한 번 더 물어봐요.</Banner>
        <Banner tone="info" title="생년월일·비밀번호까지 같으면">구분이 안 돼 등록할 수 없어요.</Banner>
      </div>

      {dup && (
        <Modal title="이미 같은 분이 있어요" onClose={() => setDup(null)}>
          <p>이미 등록된 회원과 이름·생년월일이 같아요.<br />다른 분이면 확인하고 다시 등록해 주세요.</p>
          <div className="adm-box">
            <strong>{dup.existing ? `${dup.existing.name} · ${dup.existing.village_name} · ${dup.existing.birth_date.slice(0, 4)}년생` : `${form.name} · ${form.birth_date}`}</strong>
            <span className="adm-muted adm-small">이미 등록된 회원</span>
          </div>
          {dup.existingId && (
            <Button tone="secondary" block onClick={() => navigate(`/admin/members/${dup.existingId}`)}>기존 회원 정보 보기</Button>
          )}
          <div className="adm-modal__buttons">
            <Button tone="ghost" block onClick={() => setDup(null)}>취소</Button>
            <Button block onClick={confirmDifferent} data-log="ADM-09_다른분등록_버튼" /* [로그] 11/21 */>다른 분이 맞아요, 등록</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
