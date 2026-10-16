import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { CAMERA_MOCK, CAMERA_PREVIEW_URL } from '../kiosk/face/faceConfig';

// 진행 0~1 을 3·2·1 로 보여 준다. 막 시작이면 3이다.
function holdCount(progress) {
  const left = Math.ceil((1 - progress) * 3);
  if (left < 1) return 1;
  if (left > 3) return 3;
  return left;
}

// 유지 안내가 다시 뜨는 순간부터 3초. 진행률은 끊긴 뒤에도 1 근처에 남아 숫자 1만 보여줄 수 있다.
function holdSecondsLeft(startedAt) {
  const left = Math.ceil((3000 - (Date.now() - startedAt)) / 1000);
  if (left < 1) return 1;
  if (left > 3) return 3;
  return left;
}

function Silhouette() {
  return (
    <svg className="face-preview-art" viewBox="0 0 620 620" aria-hidden="true">
      <rect width="620" height="620" rx="48" fill="currentColor" opacity="0.08" />
      <ellipse cx="310" cy="250" rx="92" ry="110" fill="currentColor" opacity="0.28" />
      <ellipse cx="310" cy="430" rx="150" ry="110" fill="currentColor" opacity="0.28" />
    </svg>
  );
}

/* 로그인 시안 동그라미. 등록 화면은 예전 그림을 그대로 쓴다. */
function PhotoPerson() {
  return (
    <svg className="photo-face-person" viewBox="0 0 200 240" aria-hidden="true">
      <circle cx="100" cy="78" r="48" fill="currentColor" />
      <path d="M24 228c10-64 42-96 76-96s66 32 76 96" fill="currentColor" />
    </svg>
  );
}

function PhotoCameraOff() {
  return (
    <svg className="photo-face-camera" viewBox="0 0 140 140" aria-hidden="true">
      <rect x="22" y="48" width="70" height="52" rx="8" fill="none" stroke="currentColor" strokeWidth="7" />
      <path d="M92 68l26-16v44L92 80" fill="none" stroke="currentColor" strokeWidth="7" strokeLinejoin="round" />
      <path d="M28 36l84 84" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 얼굴 미리보기. 주소가 있으면 그 영상을 거울처럼 뒤집고, 없으면 그림만 둔다.
 * 카메라는 원본을 준다. 각도 판단은 카메라 프로그램이 원본으로 한다(AI 10/13).
 * 사진은 여기서 만들지 않는다. 목 모드에는 영상이 없어 그림만 쓴다.
 */
export default function FacePreview({
  progress = 0,
  tone = 'normal',
  arrow = null,
  showCount = false,
  preparing = false,
  look = null,
  feed = true,
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const [holdTick, setHoldTick] = useState(0);
  const photoRef = useRef(null);
  const holdStartRef = useRef(0);
  const wasHoldRef = useRef(false);
  if (look === 'hold') {
    if (!wasHoldRef.current) {
      holdStartRef.current = Date.now();
      wasHoldRef.current = true;
    }
  } else if (wasHoldRef.current) {
    wasHoldRef.current = false;
    holdStartRef.current = 0;
  }
  const showPhoto = feed && look !== 'camera' && !preparing && !CAMERA_MOCK && Boolean(CAMERA_PREVIEW_URL) && !photoFailed;
  const radius = 290;
  const length = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(1, progress)) * length;

  useEffect(() => () => {
    // 영상이 계속 흐르지 않게
    if (photoRef.current) photoRef.current.src = '';
  }, []);

  useEffect(() => {
    if (look !== 'hold') return undefined;
    const id = window.setInterval(() => setHoldTick((value) => value + 1), 200);
    return () => window.clearInterval(id);
  }, [look]);

  return (
    <div className={`face-preview face-preview--${tone}${look ? ` face-preview--look is-${look}` : ''}`}>
      {arrow === 'left' ? <AccessibleText as="span" className="face-arrow" aria-hidden="true">←</AccessibleText> : null}
      <div className="face-preview-frame">
        {showPhoto ? (
          <img
            ref={photoRef}
            className="face-preview-photo"
            src={CAMERA_PREVIEW_URL}
            alt=""
            style={{ transform: 'scaleX(-1)' }}
            onError={() => setPhotoFailed(true)}
          />
        ) : look === 'camera' ? (
          <PhotoCameraOff />
        ) : look ? (
          <PhotoPerson />
        ) : (
          <Silhouette />
        )}
        {look ? (
          <svg className="face-preview-guide" viewBox="0 0 520 520" aria-hidden="true">
            {look === 'start' ? (
              <ellipse cx="260" cy="248" rx="168" ry="196" fill="none" stroke="#ffffff" strokeWidth="8" strokeDasharray="14 16" />
            ) : null}
            {look === 'hold' || look === 'check' ? (
              <ellipse cx="260" cy="248" rx="168" ry="196" fill="none" stroke="#2f6b4f" strokeWidth="10" />
            ) : null}
            {look === 'warn' || look === 'camera' ? (
              <ellipse cx="260" cy="248" rx="168" ry="196" fill="none" stroke={look === 'camera' ? '#9aa7ad' : '#c47a32'} strokeWidth="8" strokeDasharray="12 14" />
            ) : null}
          </svg>
        ) : null}
        {look ? null : (
        <svg className="face-preview-guide" viewBox="0 0 620 620" aria-hidden="true">
          {preparing ? null : (
            <circle
              cx="310"
              cy="310"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="16"
              strokeLinecap="round"
              strokeDasharray={`${filled} ${length}`}
              transform="rotate(-90 310 310)"
              style={{ transition: 'none' }}
            />
          )}
          <ellipse
            cx="310"
            cy="300"
            rx="150"
            ry="190"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeDasharray="14 16"
          />
          {tone === 'ok' && !preparing ? (
            <path d="M250 310l40 40 80-90" fill="none" stroke="currentColor" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
        </svg>
        )}
        {look === 'hold' ? (
          <span key={holdTick} className="photo-face-badge">{holdSecondsLeft(holdStartRef.current || Date.now())}</span>
        ) : null}
        {look === 'check' ? (
          <span className="photo-face-badge is-check" aria-hidden="true">✓</span>
        ) : null}
        {!look && showCount && !preparing ? (
          <AccessibleText as="span" className="face-count">{holdCount(progress)}</AccessibleText>
        ) : null}
      </div>
      {arrow === 'right' ? <AccessibleText as="span" className="face-arrow" aria-hidden="true">→</AccessibleText> : null}
    </div>
  );
}
