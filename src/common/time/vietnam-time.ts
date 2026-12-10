export const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: VIETNAM_TIME_ZONE,
  calendar: 'iso8601',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
  hourCycle: 'h23',
  timeZoneName: 'longOffset',
});

/** Formats an instant in Vietnam's timezone without changing the underlying Date. */
export function toVietnamDateTime(date: Date): string {
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  const offset = parts.timeZoneName.replace('GMT', '') || '+00:00';
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond}${offset}`;
}

/** Serializes Date values in JSON payloads; leaves ordinary strings untouched. */
export function serializeVietnamDates(value: unknown): unknown {
  if (value instanceof Date) return toVietnamDateTime(value);
  if (Array.isArray(value)) return value.map(serializeVietnamDates);
  if (value && typeof value === 'object' && !Buffer.isBuffer(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        serializeVietnamDates(item),
      ]),
    );
  }
  return value;
}
