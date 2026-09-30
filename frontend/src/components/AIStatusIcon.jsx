import { useEffect } from 'react';

/* 상태값 → 그림. 완료는 대기와 같고, 다시 확인은 말하는 중과 같다. */
const STATUS_SRC = {
  idle: '/assets/status/01_idle.png', // 대기: 검정, 멈춘 그림 (.png 주의)
  listening: '/assets/status/02_listening.apng', // 듣는 중: 녹색 점멸
  processing: '/assets/status/03_processing.apng', // 처리 중: 주황 점멸
  speaking: '/assets/status/04_speaking.apng', // 말하는 중: 파랑 점멸
  done: '/assets/status/01_idle.png', // 완료 → 대기와 같은 검정 (PM 결정)
  recheck: '/assets/status/04_speaking.apng', // 다시 확인 → 파랑 점멸 (PM 결정: 말하는 중과 같은 그림)
};

/* 그림이 같아도 읽어 주는 뜻은 상태값마다 다르게 둔다. */
const STATUS_LABEL = {
  idle: '대기',
  listening: '듣는 중',
  processing: '처리 중',
  speaking: '말하는 중',
  done: '완료',
  recheck: '다시 확인',
};

/** AI 상태 그림만 보여 준다. 누르는 동작은 없다. */
export default function AIStatusIcon({ status }) {
  const src = STATUS_SRC[status] || STATUS_SRC.idle;
  const label = `AI 상태: ${STATUS_LABEL[status] || '대기'}`;

  useEffect(() => {
    // 같은 파일을 가리키는 상태는 한 번만 미리 받는다.
    [...new Set(Object.values(STATUS_SRC))].forEach((file) => {
      const image = new Image();
      image.src = file;
    });
  }, []);

  return (
    <img
      className="ai-status-icon"
      src={src}
      alt={label}
      aria-label={label}
      width="106"
      height="72"
    />
  );
}
