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

function Silhouette() {
  return (
    <svg className="face-preview-art" viewBox="0 0 620 620" aria-hidden="true">
      <rect width="620" height="620" rx="48" fill="currentColor" opacity="0.08" />
      <ellipse cx="310" cy="250" rx="92" ry="110" fill="currentColor" opacity="0.28" />
      <ellipse cx="310" cy="430" rx="150" ry="110" fill="currentColor" opacity="0.28" />
    </svg>
  );
}

/**
 * 얼굴 미리보기. 주소가 있으면 그 영상을 거울처럼 뒤집고, 없으면 그림만 둔다.
 * 카메라는 원본을 준다. 각도 판단은 카메라 프로그램이 원본으로 한다(AI 10/13).
 * 사진은 여기서 만들지 않는다. 목 모드에는 영상이 없어 그림만 쓴다.
 */
export default function FacePreview({ progress = 0, tone = 'normal', arrow = null, showCount = false, preparing = false }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const photoRef = useRef(null);
  const showPhoto = !preparing && !CAMERA_MOCK && Boolean(CAMERA_PREVIEW_URL) && !photoFailed;
  const radius = 290;
  const length = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(1, progress)) * length;

  useEffect(() => () => {
    // 영상이 계속 흐르지 않게
    if (photoRef.current) photoRef.current.src = '';
  }, []);

  return (
    <div className={`face-preview face-preview--${tone}`}>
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
        ) : (
          <Silhouette />
        )}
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
        {showCount && !preparing ? (
          <AccessibleText as="span" className="face-count">{holdCount(progress)}</AccessibleText>
        ) : null}
      </div>
      {arrow === 'right' ? <AccessibleText as="span" className="face-arrow" aria-hidden="true">→</AccessibleText> : null}
    </div>
  );
}
