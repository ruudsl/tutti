/**
 * De MusicXML van een titel ophalen. Dat was een gewone link naar de API: die
 * stuurt het token niet mee, dus iedereen kreeg een 401 in plaats van een bestand.
 */
import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { haal, showError } = vi.hoisted(() => ({ haal: vi.fn(), showError: vi.fn() }));
vi.mock('../../api/client', () => ({ default: { get: haal } }));
vi.mock('../../utils/toast', () => ({ showError, showSuccess: vi.fn() }));
vi.mock('../../hooks/useVocabulary', () => ({
  useUploadMusicXML: () => ({ isPending: false }),
  useDeleteMusicXML: () => ({ isPending: false }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (sleutel: string) => sleutel }) }));

import { MusicXMLUpload } from '../MusicXMLUpload';

describe('MusicXML ophalen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:xml');
    URL.revokeObjectURL = vi.fn();
  });

  it('haalt het bestand op via de api-laag en bewaart het onder de naam van de titel', async () => {
    haal.mockResolvedValue({
      data: '<score/>',
      headers: { 'content-disposition': 'attachment; filename="Mars.musicxml"' },
    });
    let naam = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      naam = this.download;
    });
    render(<MusicXMLUpload titleId="titel-1" hasExistingData />);

    await userEvent.click(screen.getByRole('button', { name: /common.download/ }));

    await waitFor(() => expect(naam).toBe('Mars.musicxml'));
    expect(haal).toHaveBeenCalledWith('/music-pieces/title-musicxml/titel-1', { responseType: 'blob' });
  });

  it('meldt het als ophalen niet lukt', async () => {
    haal.mockRejectedValue(new Error('404'));
    render(<MusicXMLUpload titleId="titel-1" hasExistingData />);
    await userEvent.click(screen.getByRole('button', { name: /common.download/ }));
    await waitFor(() => expect(showError).toHaveBeenCalledWith('pdfTools.downloadFailed'));
  });
});
