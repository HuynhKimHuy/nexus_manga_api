import { vi } from 'vitest';
import { vietnamDateTimeSchema } from '../dto/vietnam-datetime.dto.js';
import { serializeVietnamDates, toVietnamDateTime } from './vietnam-time.js';

describe('Vietnam date-time formatting', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['2026-12-10T12:00:00.123Z', '2026-12-10T19:00:00.123+07:00'],
    ['2026-12-31T18:30:00.000Z', '2027-01-01T01:30:00.000+07:00'],
    ['2024-02-28T18:00:00.000Z', '2024-02-29T01:00:00.000+07:00'],
    ['2026-12-10T17:00:00.000Z', '2026-12-11T00:00:00.000+07:00'],
  ])('preserves the instant when formatting %s', (input, expected) => {
    const date = new Date(input);
    const timestamp = date.getTime();
    const result = toVietnamDateTime(date);
    expect(result).toBe(expected);
    expect(Date.parse(result)).toBe(timestamp);
    expect(date.getTime()).toBe(timestamp);
    expect(vietnamDateTimeSchema.safeParse(result).success).toBe(true);
  });

  it.each(['UTC', 'America/New_York'])(
    'does not depend on the server timezone: %s',
    (timezone) => {
      vi.stubEnv('TZ', timezone);
      expect(toVietnamDateTime(new Date('2026-12-10T12:00:00.000Z'))).toBe(
        '2026-12-10T19:00:00.000+07:00',
      );
    },
  );

  it('serializes nested dates without modifying the original payload or text', () => {
    const date = new Date('2026-12-10T12:00:00.000Z');
    const original = {
      createdAt: date,
      items: [{ updatedAt: date }],
      text: '2026-12-10T12:00:00.000Z',
      absent: null,
      count: 0,
    };
    expect(serializeVietnamDates(original)).toEqual({
      createdAt: '2026-12-10T19:00:00.000+07:00',
      items: [{ updatedAt: '2026-12-10T19:00:00.000+07:00' }],
      text: original.text,
      absent: null,
      count: 0,
    });
    expect(original.createdAt).toBe(date);
    expect(original.items[0].updatedAt).toBe(date);
  });
});
