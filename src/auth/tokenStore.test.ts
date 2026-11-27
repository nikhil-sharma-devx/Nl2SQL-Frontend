import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  clearTokens,
  getRefreshToken,
  getToken,
  setRefreshToken,
  setToken,
  REFRESH_TOKEN_KEY,
  TOKEN_KEY,
} from './tokenStore';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('tokenStore', () => {
  it('returns null when no tokens are stored', () => {
    expect(getToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it('persists access and refresh tokens under their own keys', () => {
    setToken('access-1');
    setRefreshToken('refresh-1');
    expect(getToken()).toBe('access-1');
    expect(getRefreshToken()).toBe('refresh-1');
    expect(localStorage.getItem(TOKEN_KEY)).toBe('access-1');
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  it('removes a token when set to null or empty string', () => {
    setToken('a');
    setRefreshToken('r');
    setToken(null);
    setRefreshToken('');
    expect(getToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it('clearTokens removes both tokens', () => {
    setToken('a');
    setRefreshToken('r');
    clearTokens();
    expect(getToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it('never throws when storage is unavailable', () => {
    const boom = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);

    expect(getToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(() => setToken('a')).not.toThrow();
    expect(() => setRefreshToken('r')).not.toThrow();
    expect(() => setToken(null)).not.toThrow();
    expect(() => clearTokens()).not.toThrow();
  });
});
