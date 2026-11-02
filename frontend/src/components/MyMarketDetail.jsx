import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMarketVisits, getMyMarketRequests } from '../api/kiosk';
import { formatWon, historyProductName } from '../marketCart';
import { applyHistoryQuantity, syncHistoryQuantity } from '../kiosk/market/historyQty';
import { marketDetailModel } from '../kiosk/market/marketDetailView';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { useSpokenLines } from '../kiosk/speech/announce';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';
import MarketLineCard from './MarketLineCard';
import MarketRemoveConfirm from './MarketRemoveConfirm';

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

  useSpokenLines(phase === 'ready' && !drop, openedSpeech.current);

  const refreshVisit = async () => {
    const data = await getMyMarketRequests({ limit: 20 });
    const day = String(row?.referenceDate || '').slice(0, 10);
    const next = (data?.visits || []).find((item) => String(item?.visit_date || '').slice(0, 10) === day) || null;
    setVisit(next);
    return next;
  };

  useEffect(() => {
    let gone = false;
    setPhase('load');
    Promise.all([getMyMarketRequests({ limit: 20 }), getMarketVisits({ limit: 20 })])
      .then(([data, visits]) => {
        if (gone) return;
        const day = String(row?.referenceDate || '').slice(0, 10);
        setVisitList(visits?.visits || []);
        setVisit((data?.visits || []).find((item) => String(item?.visit_date || '').slice(0, 10) === day) || null);
        setPhase('ready');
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

  return (
    <CommonUiLayer>
      <div
        className="my-market-detail"
        role="dialog"
        aria-modal="true"
        aria-label={model?.title || '구매 내역'}
        inert={drop ? '' : undefined}
      >
        {phase === 'load' ? <AccessibleText className="my-market-title">불러오고 있어요</AccessibleText> : null}
        {phase === 'fail' ? (
          <>
            <AccessibleText className="my-market-title">내용을 불러오지 못했어요.</AccessibleText>
            <HelpPress className="my-market-close" label="닫기" onActivate={finish} />
          </>
        ) : null}
        {phase === 'ready' && model ? (
          <>
            <AccessibleText className="my-market-title">{model.title}</AccessibleText>
            {error ? (
              <AccessibleText className="my-market-due is-error">{error}</AccessibleText>
            ) : model.deadline.text ? (
              <p className={`my-market-due${model.deadline.locked ? ' is-locked' : ''}`}>
                {model.deadline.locked ? (
                  <AccessibleText as="span">{model.deadline.text}</AccessibleText>
                ) : (
                  <>
                    <AccessibleText as="span" className="my-market-due-when">{model.deadline.due}</AccessibleText>
                    <AccessibleText as="span">{model.deadline.rest}</AccessibleText>
                  </>
                )}
              </p>
            ) : null}
            <div className="my-market-lines">
              {model.slots.map((line, index) => (
                line ? (
                  <MarketLineCard
                    key={line.key}
                    name={lineName(line)}
                    unit={line.unit || ''}
                    unitPrice={line.expected_unit_price}
                    quantity={Number(line.quantity) || 0}
                    statusLabel={line.soldOut ? '품절' : (line.status?.label || '')}
                    editable={!line.soldOut}
                    locked={line.lineLocked}
                    soldOut={Boolean(line.soldOut)}
                    busy={busyKeys.has(line.key)}
                    onChange={(next) => changeQty(line, next)}
                    onRemove={() => { setError(''); setDrop(line); }}
                  />
                ) : <div className="my-market-slot" key={`empty-${index}`} />
              ))}
            </div>
            {/* 왜: 한 쪽뿐이면 쪽 이동을 숨기고, 합계와 닫기는 여러 쪽일 때와 같은 자리에 둔다. */}
            <div className="my-market-pager">
              {model.showPager ? (
                <div className="market-cart-pager">
                  <button type="button" className="market-cart-page" disabled={model.page <= 0} onClick={() => setPage(model.page - 1)}>이전</button>
                  <span className="market-cart-page-now">{`${model.page + 1} / ${model.pageCount}쪽`}</span>
                  <button type="button" className="market-cart-page" disabled={model.page >= model.pageCount - 1} onClick={() => setPage(model.page + 1)}>다음</button>
                </div>
              ) : null}
            </div>
            <div className="market-cart-sum my-market-sum">
              <AccessibleText className="market-cart-sum-left">{`물건 ${model.summary.kinds}가지 · 총 ${model.summary.count}개`}</AccessibleText>
              <AccessibleText className="market-cart-sum-label">총 예상 금액</AccessibleText>
              <AccessibleText className="market-cart-sum-won">{formatWon(model.amount)}</AccessibleText>
              {/* 왜: 시안 합계 안내가 결제 시점까지 한 문장이다. */}
              <AccessibleText className="market-cart-sum-note">가격은 조금 달라질 수 있어요. 결제는 물건을 받을 때 해요.</AccessibleText>
            </div>
            <HelpPress className="my-market-close" label="닫기" onActivate={finish} />
          </>
        ) : null}
      </div>
      {drop ? (
        <MarketRemoveConfirm
          name={`${lineName(drop)}${drop.unit ? ` ${drop.unit}` : ''}`}
          quantity={Number(drop.quantity) || 0}
          hint={error || '신청에서 빠지고 총 예상금액이 줄어요'}
          busy={dropBusy}
          onCancel={() => { if (!dropBusy) setDrop(null); }}
          onConfirm={confirmDrop}
        />
      ) : null}
    </CommonUiLayer>
  );
}
