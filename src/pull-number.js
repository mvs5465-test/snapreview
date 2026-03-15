export function isValidPullNumber(value) {
  return Number.isInteger(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER;
}

export function coercePullNumber(value) {
  const pullNumber = Number(value);
  return isValidPullNumber(pullNumber) ? pullNumber : null;
}
