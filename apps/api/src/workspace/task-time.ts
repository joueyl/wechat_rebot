const minute = 60_000;
const chinaOffset = 8 * 60 * minute;

export function chinaTime(at: number) {
  return new Date(at + chinaOffset)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

export function webTime(value: unknown, minutes: unknown, now = Date.now()) {
  if (
    value === undefined &&
    typeof minutes === 'number' &&
    Number.isSafeInteger(minutes) &&
    minutes > 0 &&
    minutes <= 525600
  )
    return now + minutes * minute;
  if (
    minutes !== undefined ||
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)
  )
    return;
  const at = Date.parse(value + ':00+08:00');
  if (at > now && chinaTime(at).slice(0, 16) === value.replace('T', ' '))
    return at;
}
