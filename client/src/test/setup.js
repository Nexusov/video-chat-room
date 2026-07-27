import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(() => {
  cleanup();
});

Object.defineProperty(HTMLMediaElement.prototype, 'play', {
  configurable: true,
  value: vi.fn().mockResolvedValue(),
});

Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
  configurable: true,
  writable: true,
  value: null,
});

Element.prototype.scrollTo = vi.fn();
