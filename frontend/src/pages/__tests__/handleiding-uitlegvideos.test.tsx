/**
 * De uitlegvideo's in de Handleiding: ieder ziet de video's voor zijn rol, en
 * elk bestand waar de pagina naar verwijst bestaat ook echt.
 */
import '@testing-library/jest-dom';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserGuide from '../UserGuide';
import { UITLEGVIDEOS } from '../../utils/uitlegvideos';
import nl from '../../locales/nl.json';

const stand = vi.hoisted(() => ({ rol: 'member', taal: 'nl' }));

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { role: stand.rol } }) }));
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel, i18n: { language: stand.taal } }),
}));

const open = async (onderdeel: string) => userEvent.click(screen.getByRole('button', { name: onderdeel }));
const videos = () => [...document.querySelectorAll('video')].map((v) => v.getAttribute('src'));

beforeEach(() => {
  stand.rol = 'member';
  stand.taal = 'nl';
});

describe('uitlegvideo’s in de handleiding', () => {
  it('toont een lid de vijf ledenvideo’s, met ondertitels en zonder vooraf te laden', async () => {
    render(<UserGuide />);
    await open('userGuide.videos.title');

    expect(videos()).toHaveLength(5);
    expect(videos().join()).not.toMatch(/0[678]-/);
    for (const video of document.querySelectorAll('video')) {
      expect(video).toHaveAttribute('preload', 'none');
      expect(video.querySelector('track[kind="captions"]')).toBeInTheDocument();
    }
  });

  it('toont een beheerder alle acht, en de muziekcommissie ook het uploaden', async () => {
    stand.rol = 'admin';
    const { unmount } = render(<UserGuide />);
    await open('userGuide.videos.title');
    expect(videos()).toHaveLength(8);
    unmount();

    stand.rol = 'music_committee';
    render(<UserGuide />);
    await open('userGuide.videos.title');
    expect(videos()).toHaveLength(6);
    expect(videos()).toContain('/uitleg/08-bladmuziek-uploaden.mp4');
  });

  it('zet een video bij het onderdeel waar hij over gaat, en vindt hem met zoeken', async () => {
    render(<UserGuide />);
    await open('userGuide.sections.rehearsals.title');
    expect(videos()).toEqual(['/uitleg/02-aanmelden.mp4']);

    await userEvent.type(screen.getByRole('textbox'), 'videos.twoStep');
    expect(screen.getByRole('button', { name: 'userGuide.sections.profile.title' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'userGuide.sections.rehearsals.title' })).not.toBeInTheDocument();
  });

  it('zegt in een andere taal vooraf dat de video’s Nederlands zijn', async () => {
    stand.taal = 'de';
    render(<UserGuide />);
    expect(screen.getByText('userGuide.videos.dutchOnly')).toBeInTheDocument();
    expect(document.querySelector('track')).toHaveAttribute('default');
  });

  it.each(UITLEGVIDEOS)('$bestand heeft een video, ondertitels, plaatje en titel', ({ bestand, titelKey }) => {
    for (const soort of ['mp4', 'vtt', 'jpg']) {
      expect(existsSync(resolve(__dirname, `../../../public/uitleg/${bestand}.${soort}`)), `${bestand}.${soort}`).toBe(
        true,
      );
    }
    expect(nl.userGuide.videos).toHaveProperty(titelKey.replace('userGuide.videos.', ''));
  });
});
