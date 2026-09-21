import { defineConfig } from 'vitest/config';

// vitest 전용 — vite.config.js 의 BACKEND_URL 검사와 분리한다
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
});
