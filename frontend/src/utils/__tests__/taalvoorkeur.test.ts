/**
 * De taalkeuze hoort bij het account. Hij stond alleen in de browser: op een
 * ander apparaat was hij weg, en de mail kwam altijd in het Nederlands.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const nep = vi.hoisted(() => ({ bewaarTaal: vi.fn(), changeLanguage: vi.fn(), laadTaal: vi.fn(), taal: 'nl' }));
vi.mock('../../api/auth', () => ({ bewaarTaal: nep.bewaarTaal }));
vi.mock('../../i18n', () => ({
  default: {
    get language() {
      return nep.taal;
    },
    changeLanguage: nep.changeLanguage,
  },
  availableLanguages: ['nl', 'en', 'de'],
  laadTaal: nep.laadTaal,
}));

import { kiesTaal, pasTaalvoorkeurToe } from '../taalvoorkeur';

beforeEach(() => {
  vi.resetAllMocks();
  nep.taal = 'nl';
  localStorage.clear();
});

describe('na het inloggen', () => {
  it('zet de app in de bewaarde taal, met de teksten al opgehaald', async () => {
    await pasTaalvoorkeurToe('de');
    expect(nep.laadTaal).toHaveBeenCalledWith('de');
    expect(nep.changeLanguage).toHaveBeenCalledWith('de');
    expect(nep.bewaarTaal).not.toHaveBeenCalled();
  });

  it('bewaart de huidige taal als het lid er nog geen koos', async () => {
    nep.taal = 'en-GB';
    await pasTaalvoorkeurToe(null);
    expect(nep.bewaarTaal).toHaveBeenCalledWith('en');
  });

  it('doet niets als de taal al klopt, onbekend is of niet in het antwoord zit', async () => {
    await pasTaalvoorkeurToe('nl');
    await pasTaalvoorkeurToe('fr');
    await pasTaalvoorkeurToe(undefined);
    expect(nep.changeLanguage).not.toHaveBeenCalled();
    expect(nep.bewaarTaal).not.toHaveBeenCalled();
  });

  it('laat een mislukte aanvraag het inloggen niet storen', async () => {
    nep.bewaarTaal.mockRejectedValue(new Error('403'));
    await expect(pasTaalvoorkeurToe(null)).resolves.toBeUndefined();
  });
});

describe('de taalkiezer', () => {
  it('bewaart de keuze bij het account van wie is ingelogd', async () => {
    localStorage.setItem('token', 'x');
    await kiesTaal('en');
    expect(nep.changeLanguage).toHaveBeenCalledWith('en');
    expect(nep.bewaarTaal).toHaveBeenCalledWith('en');
  });

  it('vraagt niets aan de server op het inlogscherm', async () => {
    await kiesTaal('en');
    expect(nep.changeLanguage).toHaveBeenCalledWith('en');
    expect(nep.bewaarTaal).not.toHaveBeenCalled();
  });
});
