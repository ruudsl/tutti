/** Tijdschema's van workflows: wat mag erin, en wanneer passen ze. */

import { describe, it, expect } from 'vitest';
import { controleerCron, lokaalMoment, pastInCron } from '../../utils/cronschema';

const past = (cron: string, slot: string) => pastInCron(cron, { slot, datum: slot.slice(0, 10), tijd: slot.slice(11) });

describe('controleerCron', () => {
  it.each(['0 9 * * 1', '30 18 1,15 * *', '0 8-20/2 * * 1-5', '5 0 31 12 7', ' 0  9 * * * '])('neemt %s aan', (cron) =>
    expect(controleerCron(cron)).toBeNull(),
  );

  it.each([
    '',
    '0 9 * *',
    '0 24 * * *',
    '60 9 * * *',
    '0 9 0 * *',
    '0 9 * 13 *',
    '0 9 * * MON',
    '0 9-8 * * *',
    '0 */0 * * *',
  ])('weigert "%s"', (cron) => expect(controleerCron(cron)).toMatch(/Ongeldig schema/));

  it.each(['* * * * *', '*/5 * * * *', '0,30 9 * * *', '0-10 9 * * *'])('weigert %s: vaker dan elk uur', (cron) =>
    expect(controleerCron(cron)).toMatch(/één keer per uur/),
  );
});

describe('pastInCron', () => {
  // 7 september 2026 is een maandag.
  it.each([
    ['0 9 * * 1', '2026-09-07T09:00', true],
    ['0 9 * * 1', '2026-09-08T09:00', false],
    ['0 9 * * 1', '2026-09-07T09:01', false],
    ['0 9 * * 0', '2026-09-06T09:00', true],
    ['0 9 * * 7', '2026-09-06T09:00', true],
    ['0 8-20/2 * * *', '2026-09-07T10:00', true],
    ['0 8-20/2 * * *', '2026-09-07T11:00', false],
    ['0 9 1 1,7 *', '2026-07-01T09:00', true],
    // Dag en weekdag allebei gevuld: één van de twee is genoeg.
    ['0 9 13 * 5', '2026-09-13T09:00', true],
    ['0 9 13 * 5', '2026-09-04T09:00', true],
    ['0 9 13 * 5', '2026-09-07T09:00', false],
  ])('%s op %s is %s', (cron, slot, verwacht) => expect(past(cron, slot)).toBe(verwacht));
});

describe('lokaalMoment', () => {
  it('rekent in Nederlandse tijd, zomer en winter', () => {
    expect(lokaalMoment(new Date('2026-07-01T07:00:00Z')).slot).toBe('2026-07-01T09:00');
    expect(lokaalMoment(new Date('2026-01-01T23:30:00Z')).slot).toBe('2026-01-02T00:30');
  });
});
