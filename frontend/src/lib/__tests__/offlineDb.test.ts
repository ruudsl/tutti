/**
 * Tests voor de annotaties en de wachtrij waarmee ze naar de server gaan.
 *
 * `idb` is vervangen door een nabootsing in het geheugen (nepIdb.ts); verzoeken
 * gaan door de echte api-client en worden pas bij de adapter afgevangen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installeerFetchAdapter, type NepAntwoord, type NepFetch } from '../../api/__tests__/fetchAlsAdapter';
import type { Annotation } from '../../components/PdfAnnotation/types';
import { nepIdb } from './nepIdb';

vi.mock('idb', () => import('./nepIdb'));
vi.mock('../../utils/toast', () => ({ showError: vi.fn() }));
vi.mock('i18next', () => ({ default: { t: (sleutel: string, o?: { count?: number }) => `${sleutel}:${o?.count}` } }));

import { SyncManager, syncManager, bewaarVerschil, leesLokaleStand, legLokaalOver } from '../offlineDb';
import {
  bijWachtrijWijziging,
  closeDB,
  getDB,
  type ConflictRecord,
  type OfflineAnnotation,
  type SyncQueueItem,
} from '../offlineStorage';
import { showError } from '../../utils/toast';

const API = '/api';
const DB = 'harmonie-offline';

function zetOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true });
}

/** Zet ook de gedeelde syncManager om; die luistert naar het venster. */
function zetVerbinding(online: boolean) {
  zetOnline(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

/** Een SyncManager die de opgegeven online-status als startpunt neemt. */
function maakManager(online = true): SyncManager {
  zetOnline(online);
  return new SyncManager();
}

function antwoord(status: number, body: unknown = {}): NepAntwoord {
  return { ok: status >= 200 && status < 300, status, statusText: '', json: async () => body };
}

const annotatie = (id = 'a1', extra: Partial<Annotation> = {}): Annotation => ({
  id,
  musicPieceId: 'p1',
  pageNumber: 1,
  annotationType: 'freehand',
  data: { points: [{ x: 1, y: 2 }], color: '#ff0000', width: 2, opacity: 1 },
  color: '#ff0000',
  strokeWidth: 2,
  opacity: 1,
  isShared: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});

const wachtrijItem = (overrides: Partial<SyncQueueItem> = {}): SyncQueueItem => ({
  id: 'q1',
  entityType: 'annotation',
  entityId: 'a1',
  action: 'update',
  data: JSON.stringify({ color: '#00ff00' }),
  createdAt: '2026-01-01T10:00:00.000Z',
  retryCount: 0,
  ...overrides,
});

// Rechtstreeks in en uit de opslag, buiten de code onder test om.
const zetInRij = async (overrides: Partial<SyncQueueItem> = {}) =>
  void (await (await getDB()).add('syncQueue', wachtrijItem(overrides)));
const zetLokaal = async (id: string, extra: Partial<OfflineAnnotation> = {}) => {
  const { createdAt: _c, updatedAt: _u, data, ...rest } = annotatie(id);
  await (
    await getDB()
  ).put('annotations', {
    ...rest,
    data: JSON.stringify(data),
    version: 1,
    lastModified: '2026-01-01',
    syncStatus: 'pending',
    ...extra,
  });
};
const lokaal = (id: string) =>
  (nepIdb.rijen(DB, 'annotations') as unknown as OfflineAnnotation[]).find((a) => a.id === id);
const rij = () =>
  (nepIdb.rijen(DB, 'syncQueue') as unknown as SyncQueueItem[]).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
const acties = () => rij().map((item) => `${item.action} ${item.entityId}`);
const conflicten = () => nepIdb.rijen(DB, 'conflicts') as unknown as ConflictRecord[];
const verzoeken = () => fetchMock.mock.calls.map(([url, { method }]) => `${method} ${url}`);

function logIn(id: string) {
  localStorage.setItem('token', `token-van-${id}`);
  localStorage.setItem('user', JSON.stringify({ id }));
}

let fetchMock: ReturnType<typeof vi.fn<NepFetch>>;
let herstelAdapter: () => void;

beforeEach(async () => {
  // Eerst zonder verbinding: een test zet hem aan als er verstuurd moet worden.
  zetVerbinding(false);
  await closeDB();
  nepIdb.reset();
  localStorage.clear();
  localStorage.setItem('token', 'abc123');
  vi.mocked(showError).mockClear();
  fetchMock = vi.fn<NepFetch>().mockResolvedValue(antwoord(200, {}));
  herstelAdapter = installeerFetchAdapter(fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  herstelAdapter();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// =============================================================================
// Wijzigingen bewaren
// =============================================================================

describe('bewaarVerschil', () => {
  it('bewaart een nieuwe annotatie en zet hem met eigen id en tijdstip in de rij', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2036-06-01T12:00:00.000Z'));
    logIn('lid-a');

    await bewaarVerschil([], [annotatie()]);

    expect(lokaal('a1')).toMatchObject({ musicPieceId: 'p1', color: '#ff0000', syncStatus: 'pending' });
    const [item] = rij();
    expect(item).toMatchObject({
      entityType: 'annotation',
      entityId: 'a1',
      action: 'create',
      createdAt: '2036-06-01T12:00:00.000Z',
      retryCount: 0,
      gebruikerId: 'lid-a',
    });
    expect(item.id).toEqual(expect.any(String));
    expect(JSON.parse(item.data!)).toEqual({
      id: 'a1',
      musicPieceId: 'p1',
      pageNumber: 1,
      annotationType: 'freehand',
      data: JSON.stringify(annotatie().data),
      color: '#ff0000',
      strokeWidth: 2,
      opacity: 1,
      isShared: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('zet voor een bestaande annotatie alleen de verandering in de rij', async () => {
    const a = annotatie();

    await bewaarVerschil([a], [{ ...a, color: '#0000ff' }]);

    expect(acties()).toEqual(['update a1']);
    expect(JSON.parse(rij()[0].data!)).toMatchObject({ color: '#0000ff' });
    expect(lokaal('a1')).toMatchObject({ color: '#0000ff', syncStatus: 'pending' });
  });

  it('zet een verwijdering zonder gegevens in de rij en haalt de lokale kopie weg', async () => {
    await zetLokaal('a1', { syncStatus: 'synced' });

    await bewaarVerschil([annotatie()], []);

    expect(acties()).toEqual(['delete a1']);
    expect(rij()[0].data).toBeUndefined();
    expect(lokaal('a1')).toBeUndefined();
  });

  it('doet niets als er inhoudelijk niets veranderd is', async () => {
    const a = annotatie();
    await getDB();

    await bewaarVerschil([a], [a]);
    await bewaarVerschil([a], [{ ...a, updatedAt: 'later' }]);

    expect(rij()).toEqual([]);
  });

  it('houdt de volgorde aan, ook als alles in dezelfde milliseconde gebeurt', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2036-06-02T12:00:00.000Z'));
    const [a, b, c] = ['a', 'b', 'c'].map((id) => annotatie(id));

    await bewaarVerschil([a, b, c], []); // alles wissen
    await bewaarVerschil([], [a, b, c]); // ongedaan maken

    expect(acties()).toEqual(['delete a', 'delete b', 'delete c', 'create a', 'create b', 'create c']);
  });

  it('streept aanmaken en verwijderen weg als er nooit iets verstuurd is', async () => {
    const a = annotatie();
    await bewaarVerschil([], [a]);
    await bewaarVerschil([a], [{ ...a, color: '#0000ff' }]);

    await bewaarVerschil([{ ...a, color: '#0000ff' }], []);

    expect(rij()).toEqual([]);
    expect(lokaal('a1')).toBeUndefined();
  });

  it('streept niet weg wat de server al kan hebben', async () => {
    // Het antwoord op het aanmaken ging verloren: de server heeft hem misschien.
    zetVerbinding(true);
    fetchMock.mockRejectedValue(new Error('verbinding weg'));
    const a = annotatie();
    await bewaarVerschil([], [a]);
    await vi.waitFor(() => expect(rij()[0].retryCount).toBe(1));
    zetVerbinding(false);

    await bewaarVerschil([a], []);

    expect(acties()).toEqual(['create a1', 'delete a1']);
  });

  it('laat de verwijdering op de server staan als het terugzetten weer ongedaan wordt gemaakt', async () => {
    const a = annotatie();
    await bewaarVerschil([a], []);
    await bewaarVerschil([], [a]);

    await bewaarVerschil([a], []);

    expect(acties()).toEqual(['delete a1']);
  });

  it('neemt een wijziging op in het aanmaken zolang dat nog niet verstuurd is', async () => {
    const a = annotatie();
    await bewaarVerschil([], [a]);

    await bewaarVerschil([a], [{ ...a, color: '#0000ff' }]);

    expect(acties()).toEqual(['create a1']);
    expect(JSON.parse(rij()[0].data!)).toMatchObject({ id: 'a1', color: '#0000ff' });
  });

  it('wijzigt of verwijdert nooit een gedeelde annotatie van een ander', async () => {
    const vanAnder = annotatie('x1', { isOwn: false, isShared: true });
    await getDB();

    await bewaarVerschil([vanAnder], []);
    await bewaarVerschil([vanAnder], [{ ...vanAnder, color: '#0000ff' }]);
    await bewaarVerschil([], [vanAnder]);

    expect(rij()).toEqual([]);
    expect(nepIdb.rijen(DB, 'annotations')).toEqual([]);
  });

  it('verstuurt met verbinding meteen, ook wat er tijdens het versturen bij komt', async () => {
    zetVerbinding(true);
    let laatLos: (a: NepAntwoord) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise((klaar) => (laatLos = klaar)));
    const [a, b] = [annotatie('a'), annotatie('b')];

    await bewaarVerschil([], [a]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await bewaarVerschil([a], [a, b]);
    laatLos(antwoord(201));

    await vi.waitFor(() => expect(rij()).toEqual([]));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// =============================================================================
// Laden
// =============================================================================

describe('laden: de server met lokaal werk eroverheen', () => {
  const laad = async (server: Annotation[] | null) => legLokaalOver(server, await leesLokaleStand('p1', 1));
  const ids = (lijst: Annotation[]) => lijst.map((a) => a.id);

  beforeEach(() => zetOnline(true));

  it('toont niet-verstuurd werk ook als de server er niets van weet', async () => {
    await bewaarVerschil([], [annotatie('nieuw')]);

    const lijst = await laad([annotatie('s1')]);

    expect(ids(lijst)).toEqual(['s1', 'nieuw']);
    expect(lijst[1].data).toEqual(annotatie().data);
  });

  it('laat een niet-verstuurde wijziging voorgaan op de versie van de server', async () => {
    await bewaarVerschil([annotatie('s1')], [annotatie('s1', { color: '#0000ff' })]);

    expect((await laad([annotatie('s1')]))[0].color).toBe('#0000ff');
  });

  it('laat gegumd werk niet terugkomen zolang de server het nog heeft', async () => {
    await bewaarVerschil([annotatie('s1'), annotatie('s2')], [annotatie('s2')]);

    expect(ids(await laad([annotatie('s1'), annotatie('s2')]))).toEqual(['s2']);
  });

  it('toont het weer als het gummen ongedaan is gemaakt', async () => {
    await bewaarVerschil([annotatie('s1')], []);
    await bewaarVerschil([], [annotatie('s1')]);

    expect(ids(await laad([annotatie('s1')]))).toEqual(['s1']);
    expect(ids(await laad([]))).toEqual(['s1']);
  });

  it('volgt de server voor wat al verstuurd is', async () => {
    // Op een ander apparaat weggegumd: de lokale kopie telt dan niet meer.
    await zetLokaal('weg', { syncStatus: 'synced' });
    await zetLokaal('s1', { syncStatus: 'synced', color: '#0000ff' });

    const lijst = await laad([annotatie('s1')]);

    expect(ids(lijst)).toEqual(['s1']);
    expect(lijst[0].color).toBe('#ff0000');
  });

  it('gebruikt alles wat lokaal staat als de server niet antwoordt', async () => {
    await zetLokaal('verstuurd', { syncStatus: 'synced' });
    await bewaarVerschil([], [annotatie('nieuw')]);

    expect(ids(await laad(null)).sort()).toEqual(['nieuw', 'verstuurd']);
  });

  it('vult zonder verbinding een oud antwoord uit de cache aan', async () => {
    await zetLokaal('verstuurd', { syncStatus: 'synced' });
    zetOnline(false);

    expect(ids(await laad([]))).toEqual(['verstuurd']);
  });

  it('kijkt alleen naar deze bladzijde van dit stuk', async () => {
    await zetLokaal('blad2', { pageNumber: 2 });
    await zetLokaal('stuk2', { musicPieceId: 'p2' });

    expect(await laad(null)).toEqual([]);
  });

  it('toont niets van een ander lid op hetzelfde apparaat', async () => {
    logIn('lid-a');
    await bewaarVerschil([], [annotatie('van-a')]);
    await bewaarVerschil([annotatie('s1')], []);

    logIn('lid-b');

    expect(await laad(null)).toEqual([]);
    expect(ids(await laad([annotatie('s1')]))).toEqual(['s1']);
  });
});

// =============================================================================
// Verzenden
// =============================================================================

describe('processSyncQueue - verzenden', () => {
  it('verstuurt wat er wacht zodra de verbinding terugkomt', async () => {
    await zetInRij({ action: 'delete' });

    zetVerbinding(true);

    await vi.waitFor(() => expect(rij()).toEqual([]));
    expect(fetchMock).toHaveBeenCalled();
  });

  it('doet niets zolang de gebruiker offline is', async () => {
    const manager = maakManager(false);
    await zetInRij();

    await manager.processSyncQueue();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await manager.getPendingChangesCount()).toBe(1);
  });

  it('stopt met versturen zodra de verbinding wegvalt', async () => {
    const manager = maakManager(true);
    window.dispatchEvent(new Event('offline'));
    await zetInRij();

    await manager.processSyncQueue();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maakt een tekening aan op de tekenroute, met het eigen id', async () => {
    const manager = maakManager(true);
    await zetLokaal('a1');
    await zetInRij({ action: 'create', data: '{"musicPieceId":"p1"}' });

    await manager.processSyncQueue();

    const [url, opties] = fetchMock.mock.calls[0];
    expect([opties.method, url]).toEqual(['POST', `${API}/annotations/drawing`]);
    expect(JSON.parse(opties.body as string)).toEqual({ musicPieceId: 'p1', id: 'a1' });
    expect(rij()).toEqual([]);
    expect(lokaal('a1')?.syncStatus).toBe('synced');
  });

  it('werkt bij op de tekenroute en verwijdert op de gewone route', async () => {
    const manager = maakManager(true);
    await zetInRij({ id: 'q1', action: 'update' });
    await zetInRij({ id: 'q2', entityId: 'a2', action: 'delete', createdAt: '2026-01-02' });

    await manager.processSyncQueue();

    expect(verzoeken()).toEqual([`PUT ${API}/annotations/drawing/a1`, `DELETE ${API}/annotations/a2`]);
  });

  it('verstuurt een oefensessie uit de oude database naar /practice', async () => {
    const manager = maakManager(true);
    await zetInRij({ entityType: 'practiceLog', entityId: 'l1', action: 'delete' });

    await manager.processSyncQueue();

    expect(verzoeken()).toEqual([`DELETE ${API}/practice/l1`]);
  });

  it('stuurt het token mee en de gegevens als json', async () => {
    const manager = maakManager(true);
    await zetInRij();

    await manager.processSyncQueue();

    const [, opties] = fetchMock.mock.calls[0];
    expect(opties.headers).toMatchObject({ Authorization: 'Bearer abc123', 'Content-Type': 'application/json' });
    expect(opties.body).toBe(JSON.stringify({ color: '#00ff00' }));
  });

  it('verstuurt de wijzigingen op volgorde van aanmaken', async () => {
    const manager = maakManager(true);
    await zetInRij({ id: 'q-a', entityId: 'laat', action: 'delete', createdAt: '2026-01-03' });
    await zetInRij({ id: 'q-b', entityId: 'vroeg', action: 'delete', createdAt: '2026-01-01' });

    await manager.processSyncQueue();

    expect(verzoeken()).toEqual([`DELETE ${API}/annotations/vroeg`, `DELETE ${API}/annotations/laat`]);
  });

  it('overschrijft een nieuwere lokale versie niet als een eerdere wijziging aankomt', async () => {
    const manager = maakManager(true);
    const a = annotatie();
    fetchMock.mockImplementationOnce(async () => {
      await bewaarVerschil([a], [{ ...a, color: '#0000ff' }]);
      return antwoord(201, { color: '#ff0000' });
    });
    fetchMock.mockResolvedValue(antwoord(500));
    await zetLokaal('a1');
    await zetInRij({ action: 'create' });

    await manager.processSyncQueue();

    expect(lokaal('a1')).toMatchObject({ color: '#0000ff', syncStatus: 'pending' });
  });

  it('draait niet twee keer tegelijk', async () => {
    const manager = maakManager(true);
    let losmaken: (waarde: NepAntwoord) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise<NepAntwoord>((resolve) => (losmaken = resolve)));
    await zetInRij({ action: 'delete' });

    const eerste = manager.processSyncQueue();
    await manager.processSyncQueue(); // moet meteen terugkeren
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    losmaken(antwoord(200, {}));
    await eerste;

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// =============================================================================
// Mislukte synchronisatie
// =============================================================================

describe('processSyncQueue - tijdelijk mislukt', () => {
  it('houdt de wijziging in de rij en telt een poging op bij een serverfout', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(antwoord(500, {}));
    await zetInRij();

    await manager.processSyncQueue();

    expect(rij()[0].retryCount).toBe(1);
    expect(showError).not.toHaveBeenCalled();
  });

  it('houdt alles in de rij bij een netwerkfout en probeert de rest dan niet', async () => {
    const manager = maakManager(true);
    fetchMock.mockRejectedValue(new Error('Network down'));
    await zetInRij({ id: 'q1' });
    await zetInRij({ id: 'q2', entityId: 'a2', createdAt: '2026-01-02' });

    await manager.processSyncQueue();

    expect(rij().map((item) => item.retryCount)).toEqual([1, 0]);
  });

  it('verstuurt alsnog wat eerder op vijf pogingen was blijven steken', async () => {
    // Zo staan annotaties van voor december 2026 in de rij: ze gingen naar een
    // route die ze altijd afkeurde, en werden na vijf keer niet meer verstuurd.
    const manager = maakManager(true);
    await zetLokaal('a1');
    await zetInRij({ action: 'create', retryCount: 5 });

    await manager.processSyncQueue();

    expect(verzoeken()).toEqual([`POST ${API}/annotations/drawing`]);
    expect(rij()).toEqual([]);
  });

  it('verstuurt ook wat in de oude database op vijf pogingen stond', async () => {
    const { createdAt: _c, updatedAt: _u, data, ...rest } = annotatie();
    const opgeslagen = { ...rest, data: JSON.stringify(data), version: 1, lastModified: 'toen', syncStatus: 'pending' };
    nepIdb.zetNeer('HarmonieOfflineDB', 10, {
      annotations: [opgeslagen],
      syncQueue: [{ ...wachtrijItem({ action: 'create', retryCount: 5, data: JSON.stringify(opgeslagen) }) }],
      conflicts: [],
    });
    const manager = maakManager(true);

    await manager.processSyncQueue();

    expect(verzoeken()).toEqual([`POST ${API}/annotations/drawing`]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({ id: 'a1', musicPieceId: 'p1' });
    expect(rij()).toEqual([]);
    expect(lokaal('a1')?.syncStatus).toBe('synced');
  });

  it('laat één mislukte wijziging de rest van de rij niet blokkeren', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValueOnce(antwoord(500, {})).mockResolvedValueOnce(antwoord(200, {}));
    await zetInRij({ id: 'q1', entityId: 'a1', createdAt: '2026-01-01' });
    await zetInRij({ id: 'q2', entityId: 'a2', createdAt: '2026-01-02' });

    await manager.processSyncQueue();

    expect(rij().map((item) => item.id)).toEqual(['q1']);
  });

  it('laat een latere wijziging van dezelfde annotatie niet inhalen', async () => {
    // Anders komt de verwijdering aan vóór het aanmaken, en staat de gegumde
    // tekening er voorgoed.
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(antwoord(503));
    await zetInRij({ id: 'q1', action: 'create', createdAt: '2026-01-01' });
    await zetInRij({ id: 'q2', action: 'delete', createdAt: '2026-01-02' });

    await manager.processSyncQueue();
    expect(verzoeken()).toEqual([`POST ${API}/annotations/drawing`]);

    fetchMock.mockResolvedValue(antwoord(200));
    await manager.processSyncQueue();
    expect(verzoeken().slice(1)).toEqual([`POST ${API}/annotations/drawing`, `DELETE ${API}/annotations/a1`]);
    expect(rij()).toEqual([]);
  });
});

describe('processSyncQueue - afgekeurd door de server', () => {
  it.each([400, 403, 404, 413, 422])(
    'haalt een met %i afgekeurde tekening uit de rij maar bewaart hem',
    async (status) => {
      const manager = maakManager(true);
      fetchMock.mockResolvedValue(antwoord(status));
      await zetLokaal('a1');
      await zetInRij({ action: 'create' });

      await manager.processSyncQueue();

      expect(rij()).toEqual([]);
      expect(lokaal('a1')?.syncStatus).toBe('rejected');
      // En hij blijft zichtbaar, ook met een server die hem niet kent.
      expect(legLokaalOver([], await leesLokaleStand('p1', 1)).map((a) => a.id)).toEqual(['a1']);
    },
  );

  it('meldt het één keer, met het aantal annotaties', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(antwoord(400));
    await zetInRij({ id: 'q1', entityId: 'a1', action: 'create', createdAt: '2026-01-01' });
    await zetInRij({ id: 'q2', entityId: 'a2', action: 'create', createdAt: '2026-01-02' });
    await zetInRij({ id: 'q3', entityId: 'a2', action: 'update', createdAt: '2026-01-03' });

    await manager.processSyncQueue();
    await manager.processSyncQueue();

    expect(vi.mocked(showError).mock.calls).toEqual([['sync.afgekeurd:2']]);
  });

  it('ziet een verwijdering die 404 geeft als gelukt', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(antwoord(404));
    await zetInRij({ action: 'delete' });

    await manager.processSyncQueue();

    expect(rij()).toEqual([]);
    expect(showError).not.toHaveBeenCalled();
  });

  it.each(['WACHTWOORD_WIJZIGEN_VERPLICHT', 'TWEESTAP_INSTELLEN_VERPLICHT'])(
    'ziet een 403 met %s niet als afkeuring',
    async (code) => {
      const manager = maakManager(true);
      fetchMock.mockResolvedValue(antwoord(403, { code }));
      await zetInRij({ action: 'create' });

      await manager.processSyncQueue();

      expect(rij()[0].retryCount).toBe(0);
      expect(showError).not.toHaveBeenCalled();
    },
  );
});

// =============================================================================
// Verlopen sessie
// =============================================================================

describe('processSyncQueue - verlopen sessie', () => {
  it('laat bij een 401 alles staan zonder een poging te tellen', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(antwoord(401));
    await zetInRij({ id: 'q1', createdAt: '2026-01-01T00:00:00.000Z' });
    await zetInRij({ id: 'q2', createdAt: '2026-01-02T00:00:00.000Z' });

    await manager.processSyncQueue();

    expect(rij().map((item) => [item.id, item.retryCount])).toEqual([
      ['q1', 0],
      ['q2', 0],
    ]);
    // De rest zou op hetzelfde stuklopen.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('blijft alles bewaren, hoe vaak het ook gebeurt, en verstuurt na opnieuw inloggen', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(antwoord(401));
    logIn('lid-a');
    await zetInRij({ gebruikerId: 'lid-a' });
    for (let i = 0; i < 6; i++) {
      logIn('lid-a');
      await manager.processSyncQueue();
    }
    expect(rij()[0].retryCount).toBe(0);

    fetchMock.mockResolvedValue(antwoord(200));
    logIn('lid-a');
    await manager.processSyncQueue();

    expect(rij()).toEqual([]);
  });

  it('probeert niets te versturen zolang er niemand is ingelogd', async () => {
    const manager = maakManager(true);
    localStorage.clear();
    await zetInRij();

    await manager.processSyncQueue();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(rij()[0].retryCount).toBe(0);
  });
});

// =============================================================================
// Conflicten
// =============================================================================

describe('conflicten', () => {
  const conflictAntwoord = antwoord(409, { serverData: { color: '#0000ff', version: 9 } });

  it('legt bij een 409 zowel de lokale als de serverversie vast', async () => {
    const manager = maakManager(true);
    await zetLokaal('a1');
    fetchMock.mockResolvedValue(conflictAntwoord);
    await zetInRij();

    await manager.processSyncQueue();

    const [conflict] = conflicten();
    expect(JSON.parse(conflict.localData)).toMatchObject({ id: 'a1', color: '#ff0000' });
    expect(JSON.parse(conflict.serverData)).toEqual({ color: '#0000ff', version: 9 });
    expect(conflict.resolved).toBe(false);
  });

  it('markeert het lokale record als conflict en haalt de wijziging uit de rij', async () => {
    const manager = maakManager(true);
    await zetLokaal('a1');
    fetchMock.mockResolvedValue(conflictAntwoord);
    await zetInRij();

    await manager.processSyncQueue();

    expect(lokaal('a1')?.syncStatus).toBe('conflict');
    expect(await manager.getPendingChangesCount()).toBe(0);
  });

  it('bewaart een leeg serverantwoord als de server geen serverData meestuurt', async () => {
    const manager = maakManager(true);
    await zetLokaal('a1');
    fetchMock.mockResolvedValue(antwoord(409, {}));
    await zetInRij();

    await manager.processSyncQueue();

    expect(JSON.parse(conflicten()[0].serverData)).toEqual({});
  });

  it('bewaart bij een ander soort wijziging wat er verstuurd zou worden', async () => {
    const manager = maakManager(true);
    fetchMock.mockResolvedValue(conflictAntwoord);
    await zetInRij({ entityType: 'rehearsal', entityId: 'r1', data: '{"notes":"later"}' });

    await manager.processSyncQueue();

    expect(JSON.parse(conflicten()[0].localData)).toEqual({ notes: 'later' });
    expect(rij()).toEqual([]);
  });
});

// =============================================================================
// Twee leden op één apparaat
// =============================================================================

describe('twee leden op één apparaat', () => {
  it('verstuurt het werk van een lid niet onder de naam van een ander', async () => {
    // De sessie van A verloopt en B logt in, zonder dat A heeft uitgelogd.
    logIn('lid-a');
    await bewaarVerschil([], [annotatie()]);

    logIn('lid-b');
    const nieuweManager = maakManager(true);
    await nieuweManager.processSyncQueue();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(rij()).toHaveLength(1);
    expect(await nieuweManager.getPendingChangesCount()).toBe(0);

    logIn('lid-a');
    expect(await nieuweManager.getPendingChangesCount()).toBe(1);
    await nieuweManager.processSyncQueue();

    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer token-van-lid-a');
    expect(rij()).toEqual([]);
  });

  it('stopt met versturen als er halverwege wordt uitgelogd', async () => {
    const manager = maakManager(true);
    await zetInRij({ id: 'q1', createdAt: '2026-01-01T00:00:00.000Z' });
    await zetInRij({ id: 'q2', entityId: 'a2', createdAt: '2026-01-02T00:00:00.000Z' });
    fetchMock.mockImplementation(async () => {
      await (await getDB()).clear('syncQueue');
      return antwoord(500);
    });

    await manager.processSyncQueue();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    // De mislukte wijziging komt ook niet terug door het tellen van de poging.
    expect(rij()).toEqual([]);
  });

  it('verstuurt een wijziging zonder bekende maker wel', async () => {
    // Zo komen ze uit de oude database; van wie ze zijn, is niet meer te zien.
    const manager = maakManager(true);
    logIn('lid-b');
    await zetInRij();

    await manager.processSyncQueue();

    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer token-van-lid-b');
  });
});

describe('meldingen over de wachtrij', () => {
  it('meldt het als er iets bij komt en als er iets verstuurd is', async () => {
    const luisteraar = vi.fn();
    const afmelden = bijWachtrijWijziging(luisteraar);

    await bewaarVerschil([], [annotatie()]);
    expect(luisteraar).toHaveBeenCalledTimes(1);

    zetVerbinding(true);
    await vi.waitFor(() => expect(rij()).toEqual([]));
    await vi.waitFor(() => expect(luisteraar.mock.calls.length).toBeGreaterThan(1));
    afmelden();
  });
});

describe('verstuurVoorUitloggen', () => {
  it('verstuurt de rij en meldt dat er niets overblijft', async () => {
    const manager = maakManager(true);
    await zetInRij();

    expect(await manager.verstuurVoorUitloggen(1000)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('wacht ook op een ronde die al bezig was', async () => {
    const manager = maakManager(true);
    await zetInRij();
    void manager.processSyncQueue();

    expect(await manager.verstuurVoorUitloggen(1000)).toBe(0);
  });

  it('meldt zonder verbinding meteen wat er nog staat', async () => {
    const manager = maakManager(false);
    await zetInRij();

    expect(await manager.verstuurVoorUitloggen(60_000)).toBe(1);
  });

  it('wacht niet langer dan de grens op een server die niet antwoordt', async () => {
    const manager = maakManager(true);
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    await zetInRij();

    expect(await manager.verstuurVoorUitloggen(20)).toBe(1);
  });
});

describe('gedeelde syncManager', () => {
  it('is één instantie voor de hele app', () => {
    expect(syncManager).toBeInstanceOf(SyncManager);
  });
});
