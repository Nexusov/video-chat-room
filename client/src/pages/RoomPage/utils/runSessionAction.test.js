import { describe, expect, it, vi } from 'vitest';
import { runSessionAction } from './runSessionAction';

describe('runSessionAction', () => {
  it('does not report a deferred failure after its owner unmounts', async () => {
    let resolveAction;
    let isOwnerMounted = true;
    const actionResult = {
      ok: false,
      error: { message: 'Не удалось включить камеру' },
    };
    const action = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveAction = resolve;
        }),
    );
    const onClearError = vi.fn();
    const onError = vi.fn();
    const actionPromise = runSessionAction({
      action,
      isMounted: () => isOwnerMounted,
      onClearError,
      onError,
    });

    isOwnerMounted = false;
    resolveAction(actionResult);

    await expect(actionPromise).resolves.toEqual(actionResult);
    expect(onClearError).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });
});
