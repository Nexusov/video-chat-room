/** Runs a room action and reports failures only while its owner is mounted. */
export const runSessionAction = async ({
  action,
  isMounted,
  onClearError,
  onError,
}) => {
  onClearError();
  const actionResult = await action();
  const shouldReportError = isMounted() && !actionResult.ok;

  if (shouldReportError) {
    onError(actionResult.error.message);
  }

  return actionResult;
};
