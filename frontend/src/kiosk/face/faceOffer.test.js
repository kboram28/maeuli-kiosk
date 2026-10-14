import { describe, expect, it } from 'vitest';
import { shouldOfferFace } from './faceOffer';

const pin = { faceOn: true, method: 'PIN', declined: false };

describe('얼굴 등록 제안', () => {
  it('이미 등록돼 있으면 제안하지 않는다', () => {
    expect(shouldOfferFace({ ...pin, faceRegistered: 'true' })).toBe(false);
  });

  it('값이 없으면 제안한다', () => {
    expect(shouldOfferFace({ ...pin, faceRegistered: null })).toBe(true);
  });

  it('등록되지 않았으면 제안한다', () => {
    expect(shouldOfferFace({ ...pin, faceRegistered: 'false' })).toBe(true);
  });
});
