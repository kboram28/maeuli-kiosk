import { describe, expect, it } from 'vitest';
import { FACE_EMBEDDING_DIM, isValidEmbedding } from './faceConfig';

describe('얼굴 숫자 배열 검사', () => {
  it('512개 숫자는 통과한다', () => {
    const values = Array.from({ length: FACE_EMBEDDING_DIM }, (_, index) => index / 10);
    expect(isValidEmbedding(values)).toBe(true);
  });

  it('511개면 거절한다', () => {
    expect(isValidEmbedding(Array.from({ length: 511 }, () => 0))).toBe(false);
  });

  it('문자가 섞이면 거절한다', () => {
    const values = Array.from({ length: FACE_EMBEDDING_DIM }, () => 0);
    values[3] = '0';
    expect(isValidEmbedding(values)).toBe(false);
  });

  it('null 은 거절한다', () => {
    expect(isValidEmbedding(null)).toBe(false);
  });
});
