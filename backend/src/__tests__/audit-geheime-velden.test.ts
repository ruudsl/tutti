/**
 * Een wijziging van een geheim veld staat in het auditlogboek zonder de waarde.
 * Velden als passwordHash en apiKey gingen eerder gewoon mee.
 */

import { describe, it, expect, vi } from 'vitest';
import './setup';
import type * as Auditlogboek from '../routes/audit-logs';

// setup.ts vervangt het auditlogboek; hier gaat het juist om de echte.
const { computeFieldChanges } = await vi.importActual<typeof Auditlogboek>('../routes/audit-logs');

describe('wijzigingen per veld', () => {
  it.each(['password', 'passwordHash', 'password_hash', 'apiKey', 'smtpPassword', 'accessToken', 'client_secret'])(
    'toont de waarde van %s niet',
    (veld) => {
      const wijzigingen = computeFieldChanges({ [veld]: 'oude-waarde' }, { [veld]: 'nieuwe-waarde' });

      expect(wijzigingen).toEqual([{ field: veld, oldValue: '[REDACTED]', newValue: '[REDACTED]' }]);
    },
  );

  it('toont een gewoon veld wel', () => {
    expect(computeFieldChanges({ naam: 'Fanfare' }, { naam: 'Harmonie' })).toEqual([
      { field: 'naam', oldValue: 'Fanfare', newValue: 'Harmonie' },
    ]);
  });
});
