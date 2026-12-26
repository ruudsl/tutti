/**
 * Mails en berichten noemen de app bij zijn naam. De app heette eerder
 * Harmonie; leden kregen daardoor mail van een app die ze niet kenden.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const bron = resolve(__dirname, '..');
const mails = readdirSync(join(bron, 'templates/emails')).map((bestand) => `templates/emails/${bestand}`);

describe('de naam van de app', () => {
  it.each([
    ...mails,
    'services/telegram.ts',
    'services/notifications.ts',
    'utils/email.ts',
    'routes/settings.ts',
    'routes/auth.ts',
    'routes/seating-notifications.ts',
    'swagger.ts',
    'index.ts',
  ])('%s gebruikt de oude naam niet', (bestand) => {
    expect(readFileSync(join(bron, bestand), 'utf8')).not.toMatch(
      /harmonie[ -](app|team|account|muziek|api)|van harmonie/i,
    );
  });
});
