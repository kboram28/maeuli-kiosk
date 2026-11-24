import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMarketVisits, getMyMarketRequests } from '../api/kiosk';
import { formatWon, historyProductName } from '../marketCart';
import { applyHistoryQuantity, syncHistoryQuantity } from '../kiosk/market/historyQty';
import { findDetailVisit, marketDetailModel } from '../kiosk/market/marketDetailView';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { useSpokenLines } from '../kiosk/speech/announce';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';
import { StatusPopup } from './HelpTogetherScreen';
import MarketLineCard from './MarketLineCard';
import MarketRemoveConfirm from './MarketRemoveConfirm';

// 왜(11/14): 방문을 못 찾은 경우와 서버 실패는 같은 카드다. 본문만 다르다 (Figma S-35h2f).
const LOAD_FAIL_TITLE = '내용을 불러오지 못했어요';
const MISSING_DESC = '이 방문 내용은 지금 볼 수 없어요.';
const FAIL_DESC = '잠시 후 다시 확인해 주세요.';

function kstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function lineName(row) {
  return historyProductName(row) || '이름 미상';
}

export default function MyMarketDetail({ row, backRef, onClose, onChanged }) {
  const [phase, setPhase] = useState('load');
  const [visit, setVisit] = useState(null);
  const [visitList, setVisitList] = useState([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [drop, setDrop] = useState(null);
  const [dropBusy, setDropBusy] = useState(false);
  const [busyKeys, setBusyKeys] = useState(() => new Set());
  const busyRef = useRef(new Set());
  const chainRef = useRef(Promise.resolve());
  const dirtyRef = useRef(false);
  const dropBusyRef = useRef(false);
  const today = kstToday();
  const model = visit ? marketDetailModel(visit, visitList, today, page) : null;
  const openedSpeech = useRef([]);
  if (phase === 'ready' && model && openedSpeech.current.length === 0) {
    // 왜: 수량을 고치면 합계 문장이 바뀌어도, 열릴 때 읽은 안내를 다시 읽지 않는다.
    openedSpeech.current = model.spoken;
  }

  // 왜: 카드를 열면 제목과 본문 두 문장을 읽는다. 정상 방문(ready) 읽기는 바로 아래를 그대로 둔다.
  const failCard = phase === 'missing' || phase === 'fail';
  const failDesc = phase === 'missing' ? MISSING_DESC : FAIL_DESC;
  useSpokenLines(failCard, failCard ? [LOAD_FAIL_TITLE, failDesc] : []);
  useSpokenLines(phase === 'ready' && !drop, openedSpeech.current);

  const refreshVisit = async () => {
    const data = await getMyMarketRequests({ limit: 20 });
    // 왜: visit_id 로 먼저 찾는다(같은 날 방문이 둘이어도 누른 방문이 열리게).
    const next = findDetailVisit(data?.visits, row);
    setVisit(next);
    return next;
  };

  useEffect(() => {
    let gone = false;
    setPhase('load');
    Promise.all([getMyMarketRequests({ limit: 20 }), getMarketVisits({ limit: 20 })])
      .then(([data, visits]) => {
        if (gone) return;
        setVisitList(visits?.visits || []);
        const found = findDetailVisit(data?.visits, row);
        setVisit(found);
        // 왜(11/14): 지난 방문 일정이 DB에 없으면 서버가 visit_date 를 null 로 줘서 방문을 못 찾는다.
        //          그때 아무것도 안 그려 흰 상자만 뜨고 닫을 수도 없었다(8002 14:57 재현 · Figma S-35h2f)
        setPhase(found ? 'ready' : 'missing');
      })
      .catch((err) => {
        if (gone || isSessionEnded(err)) return;
        setPhase('fail');
      });
    return () => { gone = true; };
  }, [row]);

  const finish = () => {
    if (dirtyRef.current) onChanged();
    onClose();
  };

  useEffect(() => {
    if (!backRef) return undefined;
    backRef.current = () => {
      if (drop) {
        if (!dropBusyRef.current) setDrop(null);
        return true;
      }
      // 왜: 방문을 못 찾거나(missing) 서버가 실패해도(fail) [뒤로]는 지금처럼 finish()로 닫는다.
      finish();
      return true;
    };
    return () => { backRef.current = null; };
  });

  const changeQty = (line, nextQty) => {
    if (!visit || busyRef.current.has(line.key)) return;
    const next = Math.max(0, Math.min(20, nextQty));
    if (next <= 0) {
      setError('');
      setDrop(line);
      return;
    }
    if (next === Number(line.quantity)) return;
    busyRef.current.add(line.key);
    setBusyKeys(new Set(busyRef.current));
    setError('');
    const previous = visit;
    setVisit(applyHistoryQuantity([visit], line, next)[0]);
    chainRef.current = chainRef.current.then(async () => {
      try {
        await syncHistoryQuantity(line, next);
        dirtyRef.current = true;
        await refreshVisit();
      } catch (err) {
        if (isSessionEnded(err)) return;
        if (needsIdentity(err)) {
          reopenIdentity('A-09');
          return;
        }
        setVisit(previous);
        setError(err?.sentences?.[0] || '수량을 바꾸지 못했어요.');
        try { await refreshVisit(); } catch { /* 되돌린 수량을 못 받아도 안내만 남긴다. */ }
      } finally {
        busyRef.current.delete(line.key);
        setBusyKeys(new Set(busyRef.current));
      }
    });
  };

  const confirmDrop = () => {
    const line = drop;
    if (!line || dropBusyRef.current) return;
    dropBusyRef.current = true;
    setDropBusy(true);
    setError('');
    chainRef.current = chainRef.current.then(async () => {
      try {
        await syncHistoryQuantity(line, 0);
        dirtyRef.current = true;
        const next = await refreshVisit();
        setDrop(null);
        const left = (next?.items || []).filter((item) => String(item?.status?.code || '').toUpperCase() !== 'CANCELLED');
        if (!left.length) {
          onChanged();
          onClose();
        }
      } catch (err) {
        if (isSessionEnded(err)) return;
        if (needsIdentity(err)) {
          reopenIdentity('A-09');
          return;
        }
        setError(err?.sentences?.[0] || '품목을 빼지 못했어요.');
      } finally {
        dropBusyRef.current = false;
        setDropBusy(false);
      }
    });
  };

  // 왜: 이 두 단계는 StatusPopup 만 그린다. 카드에 흐림막이 이미 있어 흰 상자를 또 깔지 않는다.
  if (phase === 'missing' || phase === 'fail') {
    return (
      <StatusPopup
        title={LOAD_FAIL_TITLE}
        desc={failDesc}
        // 왜: 버튼은 [닫기] 하나다. light 를 안 주면 진한 버튼이 된다. 다시 확인하기는 없다(11/14).
        actions={[{ label: '닫기', onActivate: finish }]}
      />
    );
  }

  // 왜(11/18): 장바구니(D-02) 11/12 큰글씨 틀(.market-cart-popup)을 그대로 쓴다 — Figma 07 S-35h2 v0.2 시안(3478:28889)
  //          · h2a·h2b 쪽 넘김 · h2l 마감 지남 · h2x 빼기 확인. 옛 11/02 모양(.my-market-detail)은 쓰지 않는다.
  return (
    // 왜(11/18): 내용 보기 팝업 — 장바구니처럼 [메뉴]가 이 팝업 위에 보이게 한다 (allow-menu)
    <CommonUiLayer className="allow-menu">
      <div
        className="market-cart-popup my-market-big"
        role="dialog"
        aria-modal="true"
        aria-label={model?.title || '구매 내역'}
        inert={drop ? '' : undefined}
      >
        {phase === 'load' ? <AccessibleText className="market-cart-title">불러오고 있어요</AccessibleText> : null}
        {phase === 'ready' && model ? (
          <>
            <AccessibleText className="market-cart-title">{model.title}</AccessibleText>
            {/* 왜: 마감 줄 자리에 오류 문장을 대신 띄운다 — 줄 수가 같아 목록이 밀리지 않는다 */}
            {error ? (
              <AccessibleText className="market-cart-guide my-big-due is-error">{error}</AccessibleText>
            ) : model.deadline.text ? (
              <p className={`market-cart-guide my-big-due${model.deadline.locked ? ' is-locked' : ''}`}>
                {model.deadline.locked ? (
                  <AccessibleText as="span">{model.deadline.text}</AccessibleText>
                ) : (
                  <>
                    {/* 왜(11/02): 신청 마감 날짜는 빨간 글씨로 강조 */}
                    <AccessibleText as="span" className="my-big-due-when">{model.deadline.due}</AccessibleText>
                    <AccessibleText as="span">{model.deadline.rest}</AccessibleText>
                  </>
                )}
              </p>
            ) : <div className="market-cart-guide-slot" aria-hidden="true" />}
            <div className="market-cart-list">
              {model.slots.filter(Boolean).map((line) => (
                <MarketLineCard
                  key={line.key}
                  size="big"
                  name={lineName(line)}
                  unit={line.unit || ''}
                  unitPrice={line.expected_unit_price}
                  quantity={Number(line.quantity) || 0}
                  // 왜(11/10): 같은 물건이 상태별로 나뉘면 상태 글자로 구분한다 — 이 상세에서만 보인다
                  statusLabel={line.soldOut ? '품절' : (line.status?.label || '')}
                  editable={!line.soldOut}
                  locked={line.lineLocked}
                  soldOut={Boolean(line.soldOut)}
                  busy={busyKeys.has(line.key)}
                  // 왜(11/18 결정): −/+·[빼기]는 지금처럼 바로 서버에 저장한다
                  onChange={(next) => changeQty(line, next)}
                  onRemove={() => { setError(''); setDrop(line); }}
                />
              ))}
            </div>
            {/* 왜: 물건 수가 달라도 쪽 넘김·합계·[닫기]가 같은 높이에 오게 빈칸이 늘어난다 */}
            <div className="market-cart-grow" />
            {/* 왜(10/29): 한 쪽뿐이면 넘김 버튼은 안 그리되 높이 100 자리는 비워 둔다 */}
            <div className="market-cart-pager-slot">
              {model.showPager ? (
                <div className="market-cart-pager">
                  <button type="button" className="market-cart-page" disabled={model.page <= 0} onClick={() => setPage(model.page - 1)}>이전</button>
                  <span className="market-cart-page-now">{`${model.page + 1} / ${model.pageCount}쪽`}</span>
                  <button type="button" className="market-cart-page" disabled={model.page >= model.pageCount - 1} onClick={() => setPage(model.page + 1)}>다음</button>
                </div>
              ) : null}
            </div>
            <div className="market-cart-sum">
              <div className="market-cart-sum-left">
                {/* 왜(11/24): 장바구니와 같이 가짓수만 — 계란 「판」과 「개」가 섞이지 않게 */}
                <AccessibleText className="market-cart-sum-count">{`물건 ${model.summary.kinds}가지`}</AccessibleText>
                <AccessibleText className="market-cart-sum-pay">결제는 받을 때 해요</AccessibleText>
              </div>
              <div className="market-cart-sum-right">
                <AccessibleText className="market-cart-sum-label">총 예상</AccessibleText>
                <AccessibleText className="market-cart-sum-won">{formatWon(model.amount)}</AccessibleText>
              </div>
            </div>
            <AccessibleText className="market-cart-price-note">가격은 조금 달라질 수 있어요</AccessibleText>
            {/* 왜(11/18 결정): 버튼은 [닫기] 하나 · 청록(D-06 [닫기]와 같은 색) · 가운데 */}
            <div className="market-cart-actions">
              <HelpPress className="market-cart-next my-big-close" label="닫기" onActivate={finish} />
            </div>
          </>
        ) : null}
      </div>
      {drop ? (
        <MarketRemoveConfirm
          name={`${lineName(drop)}${drop.unit ? ` ${drop.unit}` : ''}`}
          quantity={Number(drop.quantity) || 0}
          hint={error || '신청에서 빠지고 총 예상금액이 줄어요'}
          big // 왜(11/18): 장바구니와 같은 큰글씨 확인 카드 (Figma S-35h2x v0.2 · S-20x 틀)
          busy={dropBusy}
          onCancel={() => { if (!dropBusy) setDrop(null); }}
          onConfirm={confirmDrop}
        />
      ) : null}
    </CommonUiLayer>
  );
}
