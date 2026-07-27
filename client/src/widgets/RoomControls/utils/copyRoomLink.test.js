import { describe, expect, it, vi } from 'vitest';
import { copyRoomLink } from './copyRoomLink';

describe('copyRoomLink', () => {
  it('uses Clipboard API when it is available', async () => {
    const writeText = vi.fn().mockResolvedValue();

    await expect(
      copyRoomLink({
        text: 'https://example.test/room/one',
        clipboard: { writeText },
        documentReference: document,
      }),
    ).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://example.test/room/one');
  });

  it('falls back to selection and removes its temporary element', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Denied'));
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
    const initialTextAreaCount = document.querySelectorAll('textarea').length;

    await expect(
      copyRoomLink({
        text: 'https://example.test/room/two',
        clipboard: { writeText },
        documentReference: document,
      }),
    ).resolves.toBe(true);
    expect(document.querySelectorAll('textarea')).toHaveLength(
      initialTextAreaCount,
    );
  });

  it('returns false and cleans up when the fallback throws', async () => {
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => {
        throw new Error('Copy unavailable');
      }),
    });

    await expect(
      copyRoomLink({
        text: 'https://example.test/room/three',
        clipboard: null,
        documentReference: document,
      }),
    ).resolves.toBe(false);
    expect(document.querySelector('textarea')).not.toBeInTheDocument();
  });
});
