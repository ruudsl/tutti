/** Het ingestelde uur voor de AVG-opschoning, middernacht inbegrepen. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../setup';
import { opschoonUur } from '../../scheduler/gdpr-cleanup';

describe('GDPR_CLEANUP_HOUR', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['0', 0],
    ['7', 7],
    ['23', 23],
  ])('volgt het ingestelde uur %s', (waarde, uur) => {
    vi.stubEnv('GDPR_CLEANUP_HOUR', waarde);
    expect(opschoonUur()).toBe(uur);
  });

  it.each(['', 'nacht', '24', '-1'])('valt bij %j terug op 3 uur, want anders draait de opschoning nooit', (waarde) => {
    vi.stubEnv('GDPR_CLEANUP_HOUR', waarde);
    expect(opschoonUur()).toBe(3);
  });
});
