import { afterEach, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import type { AxiosAdapter } from 'axios';
import { AxiosError } from 'axios';
import { api } from '../../api/client';
import { metVertaaldeMelding } from '..';

function zetTaal(taal: string) {
  i18n.language = taal;
}

/** Laat elk verzoek mislukken met dit antwoord, langs de echte interceptor. */
function antwoordMetFout(status: number, data: unknown): AxiosAdapter {
  return async (config) => {
    throw new AxiosError('fout', 'ERR_BAD_REQUEST', config, null, {
      status,
      statusText: '',
      headers: {},
      config,
      data,
    });
  };
}

async function foutVan(status: number, data: Record<string, unknown>): Promise<string> {
  try {
    await api.get('/x', { adapter: antwoordMetFout(status, data) });
  } catch (fout) {
    return (fout as AxiosError<{ error: string }>).response!.data.error;
  }
  throw new Error('Het verzoek had moeten mislukken.');
}

afterEach(() => zetTaal('nl'));

describe('foutmeldingen van de server', () => {
  const melding = { error: 'Muziekstuk niet gevonden.', code: 'MUZIEKSTUK_NIET_GEVONDEN' };

  it.each([
    ['nl', 'Muziekstuk niet gevonden.'],
    ['en', 'Piece not found.'],
    ['de', 'Musikstück nicht gefunden.'],
    ['en-GB', 'Piece not found.'],
  ])('staan in het %s waar elk scherm ze leest', async (taal, verwacht) => {
    zetTaal(taal);
    expect(await foutVan(404, { ...melding })).toBe(verwacht);
  });

  it('vult de gegevens in', async () => {
    zetTaal('en');
    const fout = {
      error: 'Nog beschikbaar voor "Zaal": 3',
      code: 'TE_WEINIG_KAARTEN',
      gegevens: { aantal: '3', kaartsoort: 'Zaal' },
    };
    expect(await foutVan(400, fout)).toBe('Still available for "Zaal": 3.');
  });

  it('laat de Nederlandse melding staan bij een onbekende of ontbrekende code', async () => {
    zetTaal('en');
    expect(await foutVan(400, { error: 'Nieuw.', code: 'BESTAAT_NIET' })).toBe('Nieuw.');
    expect(await foutVan(400, { error: 'Zonder code.' })).toBe('Zonder code.');
  });

  it('vertaalt ook de uitslag van de kaartscanner', async () => {
    zetTaal('de');
    const uitslag = {
      valid: false,
      message: 'Deze kaart is geannuleerd.',
      melding: { code: 'DEZE_KAART_IS_GEANNULEERD' },
    };
    expect((await metVertaaldeMelding(uitslag)).message).toBe('Diese Karte wurde storniert.');
  });
});
