// src/admin/screens/FaceLockCard.jsx
// ADM-10 잠금 해제 화면 아래 카드 — 「잠금은 이렇게 걸리고 풀려요」 + 단말 얼굴 잠금 목록 (Figma ADM-10 · 10/31)
//
//   얼굴 인식이 한 키오스크에서 10분에 10번 실패하면 그 키오스크의 얼굴 인식만 10분 쉰다(계정 잠금과 별개).
//   BE 261030 새 API:
//     · GET    /api/admin/kiosk-devices                     → 담당 마을 단말 목록 + face_locked · face_locked_seconds_left
//     · DELETE /api/admin/kiosk-devices/{deviceId}/face-lock → 얼굴 잠금 바로 풀기
//   · 단말에 이름 칸이 없어 「설치 장소(install_location) + 단말 번호 끝 4자리」로 부른다.
//     설치 장소가 비어 있으면 「마을 + 끝 4자리」(서버 값을 지어내지 않음). — BE 11/02 00228c9
//   · 남은 시간은 불러온 순간 기준이라, 잠긴 단말이 있으면 30초마다 다시 불러온다.
//   · 옛 서버(404/405)면 안내만 남기고 목록은 숨긴다.
import { useEffect, useState } from 'react';
import { useAdmin } from '../adminContext';
import { listKioskDevices, unlockKioskFace } from '../adminApi';
import { Badge, Banner, Button, Card, LoadState, useAsync } from '../AdminUi';

const RELOAD_MS = 30 * 1000;   // 잠긴 단말이 있을 때 다시 불러오는 간격

/** 단말 표시 이름: 「가상마을 경로당 키오스크 ·0001」 (device_id 끝 4자리) */
export function deviceLabel(d) {
  const tail = String(d?.device_id ?? '').replace(/-/g, '').slice(-4);
  // 왜(BE 11/02): 단말 이름 칸은 따로 없고 설치 장소(install_location)를 이름처럼 쓴다.
  //   설치 장소가 비어 있는 단말(옛 데이터)은 지금처럼 마을 이름으로 부른다.
  const place = String(d?.install_location ?? '').trim() || d?.village_name || '마을 미상';
  return `${place} 키오스크${tail ? ` ·${tail}` : ''}`;
}

/** 남은 초 → 「약 7분 남음」 (1분 미만은 「1분 안에 풀려요」) */
export function faceLockLeftText(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return '';
  if (s < 60) return '1분 안에 풀려요';
  return `약 ${Math.ceil(s / 60)}분 남음`;
}

/** 단말 운영 상태 글자 (모르는 값은 그대로) */
// BE 11/02: 해지(revoked_at) 기능이 아직 없어 ACTIVE만 나온다 → 백엔드에 없는 값은 지어내지 않는다.
//   해지 기능이 생기면 그때 값을 추가한다. 모르는 값이 오면 표에 영어 그대로 보인다.
const DEVICE_STATUS = { ACTIVE: '사용 중' };

export default function FaceLockCard() {
  const { notify } = useAdmin();
  const devices = useAsync(() => listKioskDevices(), []);
  const [busyId, setBusyId] = useState(null);   // 해제 보내는 중인 단말 (연타 막기)

  const items = devices.data?.items ?? [];
  const lockedCount = items.filter((d) => d.face_locked).length;
  const notReady = devices.error?.notReady;
  // 30초마다 다시 불러올 때 표가 깜빡이지 않게: 처음 불러올 때만 「불러오는 중」
  const firstLoading = devices.loading && !devices.data;

  // 잠긴 단말이 있으면 30초마다 다시 불러 남은 시간을 맞춘다
  useEffect(() => {
    if (!lockedCount) return undefined;
    const timer = setInterval(devices.reload, RELOAD_MS);
    return () => clearInterval(timer);
  }, [lockedCount, devices.reload]);

  async function unlock(d) {
    if (busyId) return;
    setBusyId(d.device_id);
    try {
      await unlockKioskFace(d.device_id);
      notify(`${deviceLabel(d)} 얼굴 인식을 다시 쓸 수 있어요`);
      devices.reload();
    } catch (err) {
      notify(err.text);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card title="잠금은 이렇게 걸리고 풀려요">
      <ol className="adm-lock-steps">
        <li><strong>단말 1분 잠금</strong> 같은 키오스크에서 비밀번호 5회 실패 · 1분 뒤 자동 해제</li>
        <li><strong>단말 30분 잠금</strong> 같은 키오스크에서 10회 실패 · 30분 뒤 자동 해제</li>
        <li className="is-red"><strong>계정 잠금</strong> 모든 키오스크 합계 15회 · 위 목록에서 관리자가 풀어요</li>
      </ol>

      <div className="adm-facelock">
        <div className="adm-facelock__head">
          <strong>단말 얼굴 잠금</strong>
          <Badge tone="blue">10분 뒤 자동 해제</Badge>
          {!firstLoading && !notReady && (
            <Badge tone={lockedCount ? 'red' : 'green'}>{lockedCount ? `잠긴 단말 ${lockedCount}대` : '잠긴 단말 없음'}</Badge>
          )}
          <Button tone="ghost" small onClick={devices.reload} disabled={devices.loading}>새로고침</Button>
        </div>
        <p className="adm-muted">
          한 키오스크에서 10분 안에 얼굴 인식이 10번 실패하면 그 키오스크의 얼굴 인식만 10분 쉬어요.
          회원 계정은 잠기지 않고 「전화번호 + 비밀번호」로 들어갈 수 있어요. 시연 중이면 [얼굴 잠금 풀기]로 바로 풀어요.
        </p>

        {notReady ? (
          <Banner tone="warn" title="이 서버에는 단말 목록 API 가 없어요">10분이 지나면 저절로 풀려요.</Banner>
        ) : (
          <>
            <LoadState loading={firstLoading} error={devices.error} onRetry={devices.reload}
              empty={!firstLoading && !items.length} emptyText="담당 마을에 등록된 키오스크가 없어요." />
            {items.length > 0 && (
              <table className="adm-table">
                <thead><tr><th>단말</th><th>마을</th><th>운영</th><th>얼굴 인식</th><th aria-label="동작" /></tr></thead>
                <tbody>
                  {items.map((d) => (
                    <tr key={d.device_id} className={d.face_locked ? 'is-danger' : ''}>
                      <td><strong>{deviceLabel(d)}</strong></td>
                      <td>{d.village_name || '—'}</td>
                      <td>{DEVICE_STATUS[d.device_status] ?? d.device_status}</td>
                      <td>
                        {d.face_locked
                          ? <><Badge tone="red">잠김</Badge> <span className="adm-muted">{faceLockLeftText(d.face_locked_seconds_left)}</span></>
                          : <Badge tone="green">정상</Badge>}
                      </td>
                      <td className="adm-right">
                        {d.face_locked && (
                          <Button tone="danger" small disabled={busyId === d.device_id} onClick={() => unlock(d)}>
                            {busyId === d.device_id ? '푸는 중…' : '얼굴 잠금 풀기'}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
      <p className="adm-muted adm-small">※ 횟수·시간은 서버 설정값(identity.lock_short_count 5 · lock_long_count 10 · account_lock_total 15 · face_fail_lock_count 10 · face_fail_lock_minutes 10) 기준</p>
    </Card>
  );
}
