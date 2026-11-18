import { defineConfig } from 'vitest/config';

// vitest 전용 — vite.config.js 의 BACKEND_URL 검사와 분리한다
export default defineConfig({
  test: {
    environment: 'node',
    // 왜(11/17 선 멘트): 선 멘트 화면 시험 파일이 jsx 라 이 확장자도 돌린다.
    include: ['src/**/*.test.js', 'src/**/*.test.jsx'],
  },
});
