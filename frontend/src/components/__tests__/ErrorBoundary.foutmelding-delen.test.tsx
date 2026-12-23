/**
 * Het foutscherm meldt zelf dat de foutinformatie gekopieerd is. Dat ging met
 * `alert` en `prompt`; een toast kan hier niet, want de hele app kan
 * omgevallen zijn.
 */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  withTranslation: () => (Onderdeel: React.ComponentType<Record<string, unknown>>) => (props: object) => (
    <Onderdeel {...props} t={(sleutel: string) => sleutel} />
  ),
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

import { ErrorBoundary } from '../ErrorBoundary';

const Stuk = () => {
  throw new Error('kapot onderdeel');
};
const writeText = vi.fn();

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(
    <ErrorBoundary>
      <Stuk />
    </ErrorBoundary>,
  );
});
afterEach(() => vi.restoreAllMocks());

describe('foutinformatie delen vanuit het foutscherm', () => {
  it('zegt dat de foutinformatie gekopieerd is', async () => {
    writeText.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'errorBoundary.reportProblem' }));
    expect(await screen.findByText('errorBoundary.copiedToClipboard')).toBeInTheDocument();
    expect(writeText.mock.calls[0][0]).toContain('kapot onderdeel');
  });

  it('zet de tekst op het scherm als kopiëren niet mag', async () => {
    writeText.mockRejectedValue(new Error('geweigerd'));
    fireEvent.click(screen.getByRole('button', { name: 'errorBoundary.reportProblem' }));
    const veld = await screen.findByLabelText('errorBoundary.copyErrorInfo');
    expect((veld as HTMLTextAreaElement).value).toContain('kapot onderdeel');
  });
});
