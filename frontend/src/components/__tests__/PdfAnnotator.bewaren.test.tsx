/**
 * Een tekening moet er na herladen nog staan, en gegumd werk mag niet terugkomen.
 *
 * Tekeningen werden nooit opgeslagen: de wachtrij stuurde ze naar een route die
 * ze afkeurde, en gummen en ongedaan maken gingen helemaal niet naar de server.
 * Dat bleef onopgemerkt omdat elke test de opslag of de server had weggemockt.
 *
 * Daarom loopt hier alles door de echte code, van de knop tot het verzoek. De
 * server is nagemaakt en doet wat routes/annotations.ts doet, ook het weigeren
 * van een tekening op de route voor notities.
 */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Annotation, AnnotationCanvasProps, Stroke } from '../PdfAnnotation/types';

vi.mock('idb', () => import('../../lib/__tests__/nepIdb'));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../PdfAnnotation/AnnotationCanvas', () => {
  const Doek = ({
    annotations,
    onAnnotationAdd,
    onAnnotationDelete,
    musicPieceId,
    pageNumber,
  }: AnnotationCanvasProps) => (
    <div data-testid="doek">
      <span data-testid="plek">{annotations.map((a) => JSON.stringify((a.data as Stroke).points[0])).join()}</span>
      <span data-testid="opdoek">{annotations.map((a) => a.color).join(',') || 'leeg'}</span>
      <button
        onClick={() =>
          onAnnotationAdd({
            musicPieceId,
            pageNumber,
            annotationType: 'freehand',
            data: { points: [{ x: 1, y: 2 }], color: '#DC2626', width: 2, opacity: 1 },
            color: `#haal${annotations.length + 1}`,
            strokeWidth: 2,
            opacity: 1,
            isShared: false,
          })
        }
      >
        teken iets
      </button>
      {/* Eén veeg over alles: het doek meldt elke geraakte annotatie apart. */}
      <button onClick={() => annotations.forEach((a) => onAnnotationDelete(a.id))}>gum alles in één veeg</button>
      <button onClick={() => annotations[0] && onAnnotationDelete(annotations[0].id)}>gum de eerste weg</button>
    </div>
  );
  return { default: Doek, AnnotationCanvas: Doek };
});

import { PdfAnnotator } from '../PdfAnnotation';
import { installeerFetchAdapter, type NepAntwoord } from '../../api/__tests__/fetchAlsAdapter';
import { nepIdb } from '../../lib/__tests__/nepIdb';
import { closeDB } from '../../lib/offlineStorage';

const STUK = 'stuk-1';

/** Wat er op de server staat. */
let opServer: Annotation[];
let serverBereikbaar: boolean;
let herstelAdapter: () => void;

const antwoord = (status: number, body: unknown = {}): NepAntwoord => ({
  ok: status < 400,
  status,
  statusText: '',
  json: async () => body,
});

async function server(url: string, { method, body }: { method: string; body: unknown }): Promise<NepAntwoord> {
  if (!serverBereikbaar) throw new Error('geen verbinding');
  const gegevens = body ? JSON.parse(body as string) : {};
  const pad = url.replace('/api/annotations', '');
  if (pad === '/stamps') return antwoord(200, []);
  if (method === 'GET') {
    return antwoord(
      200,
      opServer.filter((a) => pad === `/${a.musicPieceId}/${a.pageNumber}`),
    );
  }
  if (method === 'POST' && pad === '/drawing') {
    if (!opServer.some((a) => a.id === gegevens.id)) opServer.push({ ...gegevens, isOwn: true });
    return antwoord(201, gegevens);
  }
  // De route voor notities eist een plek en kent geen tekeningen.
  if (method === 'POST') return antwoord(400, { error: 'Validatiefout.' });
  if (method === 'DELETE') {
    const id = pad.slice(1);
    // Van een ander kan niet weg; dat is dezelfde 404 als "bestaat niet".
    const stondEr = opServer.some((a) => a.id === id && a.isOwn);
    opServer = opServer.filter((a) => a.id !== id || !a.isOwn);
    return antwoord(stondEr ? 200 : 404);
  }
  return antwoord(404);
}

beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

beforeEach(async () => {
  await closeDB();
  nepIdb.reset();
  opServer = [];
  serverBereikbaar = true;
  localStorage.clear();
  localStorage.setItem('token', 'abc');
  localStorage.setItem('user', '{"id":"lid-a"}');
  herstelAdapter = installeerFetchAdapter(server);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  herstelAdapter();
  vi.restoreAllMocks();
});

/** De pagina openen, of herladen: niets uit het geheugen van het component blijft over. */
async function herlaad(breedte = 600) {
  cleanup();
  await closeDB();
  render(
    <PdfAnnotator musicPieceId={STUK} pageNumber={1} pageWidth={breedte} pageHeight={(breedte * 4) / 3} scale={1} />,
  );
  await screen.findByTestId('doek');
}
const opDoek = () => screen.getByTestId('opdoek').textContent;
const klik = (naam: string) => userEvent.click(screen.getByRole('button', { name: naam }));
const inRij = () => nepIdb.rijen('harmonie-offline', 'syncQueue');
const rijLeeg = () => waitFor(() => expect(inRij()).toEqual([]));

describe('tekenen en herladen', () => {
  it('zet een tekening op de server en toont hem na herladen', async () => {
    await herlaad();
    await klik('teken iets');
    await waitFor(() => expect(opServer).toHaveLength(1));
    await rijLeeg();

    await herlaad();

    expect(opDoek()).toBe('#haal1');
  });

  it('toont de tekening ook op een ander apparaat', async () => {
    await herlaad();
    await klik('teken iets');
    await waitFor(() => expect(opServer).toHaveLength(1));

    await closeDB();
    nepIdb.reset(); // een schoon profiel
    await herlaad();

    expect(opDoek()).toBe('#haal1');
  });

  it('zet een tekening op een groter scherm bij dezelfde noot', async () => {
    await herlaad(600);
    await klik('teken iets'); // op (1, 2) van een pagina van 600 breed
    await waitFor(() => expect(opServer).toHaveLength(1));

    await closeDB();
    nepIdb.reset();
    await herlaad(1200);
    expect(screen.getByTestId('plek')).toHaveTextContent('{"x":2,"y":4}');

    // En terug: het bewaarde blijft ongewijzigd, er wordt niet op omgerekend werk verder gerekend.
    await klik('teken iets');
    await waitFor(() => expect(opServer).toHaveLength(2));
    await herlaad(600);
    expect(screen.getByTestId('plek')).toHaveTextContent('{"x":1,"y":2},{"x":0.5,"y":1}');
  });

  it('houdt gegumd werk weg na herladen, ook bij meer haken in één veeg', async () => {
    await herlaad();
    await klik('teken iets');
    await klik('teken iets');
    await waitFor(() => expect(opServer).toHaveLength(2));

    await klik('gum alles in één veeg');
    expect(opDoek()).toBe('leeg');
    await waitFor(() => expect(opServer).toEqual([]));

    await herlaad();
    expect(opDoek()).toBe('leeg');
  });

  it('brengt ongedaan maken, opnieuw en alles wissen naar de server', async () => {
    await herlaad();
    await klik('teken iets');
    await klik('teken iets');
    await waitFor(() => expect(opServer).toHaveLength(2));

    await klik('annotationToolbar.undo');
    await waitFor(() => expect(opServer.map((a) => a.color)).toEqual(['#haal1']));

    await klik('annotationToolbar.redo');
    await waitFor(() => expect(opServer.map((a) => a.color)).toEqual(['#haal1', '#haal2']));

    await klik('annotationToolbar.clearAll');
    await klik('common.delete');
    await waitFor(() => expect(opServer).toEqual([]));

    await klik('annotationToolbar.undo');
    await waitFor(() => expect(opServer).toHaveLength(2));
    await rijLeeg();
    await herlaad();
    expect(opDoek()).toBe('#haal1,#haal2');
  });

  it('bewaart alles zonder server, en verstuurt het later', async () => {
    await herlaad();
    await klik('teken iets');
    await waitFor(() => expect(opServer).toHaveLength(1));
    await rijLeeg();

    serverBereikbaar = false;
    await klik('gum de eerste weg');
    await klik('teken iets');
    await waitFor(() => expect(inRij()).toHaveLength(2));
    await herlaad();
    expect(opDoek()).toBe('#haal1');

    // De server is er weer, maar weet nog van niets.
    const oude = opServer[0].id;
    serverBereikbaar = true;
    await herlaad();
    expect(opDoek()).toBe('#haal1');

    await klik('teken iets'); // versturen begint weer bij de volgende handeling
    await rijLeeg();
    expect(opServer).toHaveLength(2);
    expect(opServer.map((a) => a.id)).not.toContain(oude);
  });

  it('laat een gedeelde annotatie van een ander staan, wat je ook doet', async () => {
    const vanAnder: Annotation = {
      id: 'van-ander',
      musicPieceId: STUK,
      pageNumber: 1,
      annotationType: 'freehand',
      data: { points: [], color: '#ander', width: 2, opacity: 1 },
      color: '#ander',
      strokeWidth: 2,
      opacity: 1,
      isShared: true,
      isOwn: false,
      createdAt: '',
      updatedAt: '',
    };
    opServer = [vanAnder];
    await herlaad();

    await klik('gum alles in één veeg');
    expect(opDoek()).toBe('#ander');
    await klik('teken iets');
    await klik('annotationToolbar.clearAll');
    await klik('common.delete');

    expect(opDoek()).toBe('#ander');
    await rijLeeg();
    expect(opServer).toEqual([vanAnder]);
  });
});
