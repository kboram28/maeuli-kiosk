// src/admin/screens/MemberDetailScreen.jsx
// ADM-05 회원 상세 · ADM-07 잠금 해제 완료
//   API-MBR-03 GET /api/admin/members/{id}
//   · 왼쪽: 기본 정보 — phone(전체 번호)은 maskPhone 으로 가운데를 가려 보여 준다 (BE 261030 phone·face_registered)
//   · 오른쪽: 본인 확인 상태(pin_status) + [잠금 해제] 또는 [비밀번호 초기화]
//   · 주소에 ?unlock=1 이 있으면 잠금 해제 팝업을 바로 연다 (대시보드·목록의 [잠금 해제] 버튼)
import { useState } from 'react';
import { useAdmin } from '../adminContext';
import { getMember } from '../adminApi';
import { formatOrderTime, maskPhone, registrationStatus } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Button, Card, LoadState, useAsync } from '../AdminUi';
import UnlockModal from './UnlockModal';

const GENDER = { M: '남', F: '여', MALE: '남', FEMALE: '여' };

export default function MemberDetailScreen({ memberId, openUnlock }) {
  const { notify } = useAdmin();
  const detail = useAsync(() => getMember(memberId), [memberId]);
  const [modal, setModal] = useState(openUnlock);
  const m = detail.data;
  // 회원 등록 상태 한글·색
  const rs = registrationStatus(m?.registration_status);

  function closeModal() {
    setModal(false);
    // ?unlock=1 을 지워 새로고침해도 팝업이 다시 뜨지 않게
    if (openUnlock) navigate(`/admin/members/${memberId}`, { replace: true });
  }

  return (
    <div className="adm-stack">
      <nav className="adm-crumb">
        <button type="button" className="adm-link" onClick={() => navigate('/admin/members')}>회원 목록</button>
        {m && <> › <button type="button" className="adm-link" onClick={() => navigate(`/admin/members?village=${m.village_id}`)}>{m.village_name}</button> › <span>{m.name}</span></>}
      </nav>
      <LoadState loading={detail.loading} error={detail.error} onRetry={detail.reload} />
      {m && (
        <>
          <div className="adm-hello">
            <h2>{m.name}</h2>
            {m.pin_status.locked ? <Badge tone="red">계정 잠김</Badge> : <Badge tone="green">정상</Badge>}
            <Badge tone={rs.tone}>{rs.label}</Badge>
          </div>
          <div className="adm-two">
            <Card title="기본 정보">
              <dl className="adm-kv">
                <dt>이름</dt><dd>{m.name}</dd>
                <dt>마을</dt><dd>{m.village_name}</dd>
                <dt>생년월일</dt><dd>{m.birth_date}</dd>
                <dt>성별</dt><dd>{GENDER[m.gender] ?? m.gender ?? '—'}</dd>
                <dt>등록 상태</dt><dd><Badge tone={rs.tone}>{rs.label}</Badge></dd>
                <dt>정보 버전</dt><dd>profile_version {m.profile_version}</dd>
                <dt>회원 번호</dt><dd className="adm-muted">{m.member_id}</dd>
                <dt>전화번호</dt>
                {/* 서버가 phone 을 안 주면(옛 서버) 「서버 값 없음」, null 이면 등록 안 됨, 있으면 가려서 */}
                <dd>{m.phone === undefined ? <ServerMissing /> : (maskPhone(m.phone) || '등록 안 됨')}</dd>
                <dt>얼굴 등록</dt>
                <dd>{m.face_registered === undefined ? <ServerMissing /> : (m.face_registered ? '등록됨' : '등록 안 함')}</dd>
              </dl>
            </Card>
            <Card
              title="본인 확인 상태"
              extra={m.pin_status.locked ? <Badge tone="red">잠김</Badge> : <Badge tone="green">정상</Badge>}
              danger={m.pin_status.locked}
              ok={!m.pin_status.locked}
              className="adm-two__side"
            >
              <div className="adm-nums">
                <div><span>비밀번호 실패 합계</span><strong className={m.pin_status.locked ? 'is-red' : 'is-green'}>{m.pin_status.pin_failed_total}회</strong></div>
                <div><span>잠긴 시각</span><strong>{m.pin_status.account_locked_at ? formatOrderTime(m.pin_status.account_locked_at) : '—'}</strong></div>
              </div>
              {m.pin_status.locked ? (
                <>
                  <p className="adm-muted">모든 키오스크에서 비밀번호를 합계 15회 틀려 계정이 잠겼어요. 키오스크에서는 「면사무소에서 연락드릴 거예요」라고 안내하고 있어요.</p>
                  <ol className="adm-steps">
                    <li>회원 본인인지 전화로 확인해요</li>
                    <li>새 비밀번호 4자리를 정해 알려 드려요</li>
                    <li>키오스크별 잠금·실패 횟수도 함께 0으로 돌아가요</li>
                  </ol>
                  <Button tone="danger" block onClick={() => setModal(true)}>비밀번호 초기화 · 잠금 해제</Button>
                </>
              ) : (
                <>
                  <p className="adm-muted">키오스크에서 전화번호와 비밀번호로 확인할 수 있어요. 번호를 잊었다면 새로 정해 줄 수 있어요.</p>
                  <Button tone="secondary" block onClick={() => setModal(true)}>비밀번호 초기화</Button>
                </>
              )}
            </Card>
          </div>
          {modal && (
            <UnlockModal
              memberId={m.member_id}
              memberName={m.name}
              locked={m.pin_status.locked}
              onClose={closeModal}
              onDone={() => {
                notify(m.pin_status.locked
                  ? `${m.name} 님 잠금을 풀었어요 · 키오스크별 잠금과 해제 요청도 함께 처리됐어요`
                  : `${m.name} 님 비밀번호를 새로 정했어요`);
                closeModal();
                detail.reload();     // 오른쪽 카드를 「정상」으로 다시 그린다 (ADM-07)
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

/** 서버 응답에 아직 없는 값 */
function ServerMissing() {
  return <span className="adm-muted">서버 값 없음 <Badge tone="cream">BE 확인 필요</Badge></span>;
}
