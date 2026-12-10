import { z } from 'zod';

export const vietnamDateTimeSchema = z.iso.datetime({ offset: true }).meta({
  description: 'ISO 8601 date-time in Asia/Ho_Chi_Minh (UTC+07:00).',
  example: '2026-12-10T19:00:00.000+07:00',
});
