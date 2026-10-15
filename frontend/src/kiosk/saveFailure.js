// ST-5 저장 실패. 저장(POST)이 서버에 닿았는지 모르는 실패만 가른다.
// 이때는 화면마다 다른 한 줄 문구 대신 「저장되지 않았어요」 팝업을 연다.
// 서버 문장(user_sentences)은 쓰지 않는다. 팝업 문구로 통일한다.

/** 저장됐는지 모르는 실패면 true. 업무 오류·본인 확인·세션 끝남은 false. */
export function isSaveUnknown(err) {
  if (!err) return false;
  // 실서버 저장 실패는 전부 이 코드다. 500 · 「잠시 문제가 생겼어요.」
  if (err.code === 'INTERNAL_ERROR') return true;
  // client.js 가 fetch 실패 때 만든다. 서버에 닿았는지 모른다.
  if (err.code === 'NETWORK') return true;
  // 실서버는 만들지 않는다. 목·옛 명세용 안전망이다.
  if (err.code === 'SAVE_FAILED') return true;
  return Number(err.status) >= 500;
}

/**
 * [다시 확인하기] 한 번. 먼저 저장됐는지 보고, 안 됐을 때만 같은 내용으로 한 번 다시 보낸다.
 * check 는 저장된 줄을 돌려준다. 없으면 null.
 * 결과 kind: 'saved'(이미 저장됨 · found) · 'sent'(다시 보내서 저장됨 · res)
 *           · 'unknown'(아직 모름 · 팝업 그대로) · 'error'(업무 오류 · error)
 */
export async function recheckSave({ check, resend }) {
  let found;
  try {
    found = await check();
  } catch {
    // 조회가 안 되면 다시 보내지 않는다. 중복 저장 위험이 있다.
    return { kind: 'unknown' };
  }
  if (found) return { kind: 'saved', found };
  try {
    return { kind: 'sent', res: await resend() };
  } catch (error) {
    if (error?.code === 'ALREADY_PROCESSED') {
      // 그사이 처리됐다는 뜻이다. 한 번 더 보고 저장돼 있으면 완료로 본다.
      try {
        const again = await check();
        if (again) return { kind: 'saved', found: again };
      } catch {
        return { kind: 'unknown' };
      }
      return { kind: 'error', error };
    }
    if (isSaveUnknown(error)) return { kind: 'unknown' };
    return { kind: 'error', error };
  }
}
