/**
 * Annotaties op bladmuziek: lokaal bewaren, en via een wachtrij naar de server.
 *
 * Elke wijziging komt eerst in de wachtrij, ook met verbinding. Zo gaat er niets
 * verloren als het versturen mislukt, en is er maar één weg naar de server. De
 * opslag zelf staat in offlineStorage.ts.
 */

import axios from 'axios';
import i18n from 'i18next';
import api, { CODE_TWEESTAP_INSTELLEN_VERPLICHT, CODE_WACHTWOORD_WIJZIGEN_VERPLICHT } from '../api/client';
import type { Annotation } from '../components/PdfAnnotation/types';
import { showError } from '../utils/toast';
import {
  getDB,
  meldWachtrijWijziging,
  type ConflictRecord,
  type OfflineAnnotation,
  type SyncQueueItem,
} from './offlineStorage';

/** Andere soorten dan annotaties kunnen alleen nog uit de oude database komen. */
const PADEN: Record<Exclude<SyncQueueItem['entityType'], 'annotation'>, string> = {
  musicPiece: '/music-pieces',
  rehearsal: '/rehearsals',
  practiceLog: '/practice',
};

const METHODEN = { create: 'POST', update: 'PUT', delete: 'DELETE' } as const;

/** Antwoorden waarbij nog een keer versturen niets verandert. */
const AFKEURINGEN = [400, 403, 404, 413, 422];

function huidigeGebruikerId(): string | undefined {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null')?.id;
  } catch {
    return undefined;
  }
}

/**
 * De opslag blijft staan als de sessie verloopt. Logt daarna een ander lid in
 * op hetzelfde apparaat, dan mag die het werk van zijn voorganger niet zien en
 * niet onder eigen naam versturen. Wat geen eigenaar heeft (uit de oude
 * database) gaat wel mee: van wie het is, valt niet meer na te gaan.
 */
function isVanHuidigeGebruiker(record: { gebruikerId?: string }): boolean {
  return record.gebruikerId === undefined || record.gebruikerId === huidigeGebruikerId();
}

let laatsteTijdstip = 0;

/**
 * Het moment nu, maar altijd later dan het vorige. De wachtrij staat op volgorde
 * van dit tijdstip, en twee wijzigingen in dezelfde milliseconde mogen niet
 * omdraaien.
 */
function volgendTijdstip(): string {
  laatsteTijdstip = Math.max(Date.now(), laatsteTijdstip + 1);
  return new Date(laatsteTijdstip).toISOString();
}

// =============================================================================
// Annotaties wijzigen
// =============================================================================

/** Wat de server van een bestaande annotatie kan bijwerken. */
function inhoudVan(annotatie: Annotation) {
  return {
    data: JSON.stringify(annotatie.data),
    color: annotatie.color,
    strokeWidth: annotatie.strokeWidth,
    opacity: annotatie.opacity,
    isShared: annotatie.isShared,
  };
}

/**
 * Bewaart het verschil tussen twee standen van een bladzijde en zet het in de
 * wachtrij. Tekenen, gummen, ongedaan maken en wissen zijn hier allemaal
 * hetzelfde: er is iets bij, weg of anders.
 *
 * Annotaties van een ander tellen niet mee, wat er ook met ze gebeurt.
 */
export async function bewaarVerschil(vorige: Annotation[], volgende: Annotation[]): Promise<void> {
  const eigen = (lijst: Annotation[]) => new Map(lijst.filter((a) => a.isOwn !== false).map((a) => [a.id, a]));
  const oud = eigen(vorige);
  const nieuw = eigen(volgende);

  const verwijderd = [...oud.keys()].filter((id) => !nieuw.has(id));
  const gewijzigd = [...nieuw.values()].filter((annotatie) => {
    const eerder = oud.get(annotatie.id);
    return eerder !== annotatie && (!eerder || !zelfdeInhoud(eerder, annotatie));
  });
  if (verwijderd.length === 0 && gewijzigd.length === 0) return;

  const gebruikerId = huidigeGebruikerId();
  const tx = (await getDB()).transaction(['annotations', 'syncQueue'], 'readwrite');
  const annotaties = tx.objectStore('annotations');
  const wachtrij = tx.objectStore('syncQueue');
  const rij = (await wachtrij.getAll()).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));

  /** De wijzigingen vanaf de laatste create die de server nog niet kan hebben. */
  const nooitVerstuurd = (id: string): SyncQueueItem[] => {
    const vanDeze = rij.filter((item) => item.entityType === 'annotation' && item.entityId === id);
    const begin = vanDeze.map((item) => item.action === 'create' && !item.verstuurd).lastIndexOf(true);
    return begin === -1 ? [] : vanDeze.slice(begin);
  };
  const zetInRij = (entityId: string, action: SyncQueueItem['action'], data?: object) =>
    wachtrij.add({
      id: crypto.randomUUID(),
      entityType: 'annotation',
      entityId,
      action,
      data: data && JSON.stringify(data),
      createdAt: volgendTijdstip(),
      retryCount: 0,
      gebruikerId,
    });

  for (const id of verwijderd) {
    await annotaties.delete(id);
    const weg = nooitVerstuurd(id);
    if (weg.length > 0) {
      for (const item of weg) await wachtrij.delete(item.id);
    } else {
      await zetInRij(id, 'delete');
    }
  }

  for (const annotatie of gewijzigd) {
    const { id, musicPieceId, pageNumber, annotationType } = annotatie;
    const inhoud = inhoudVan(annotatie);
    const volledig = { id, musicPieceId, pageNumber, annotationType, ...inhoud };
    await annotaties.put({
      ...volledig,
      version: 1,
      lastModified: new Date().toISOString(),
      // Ook met verbinding: pas 'synced' als de server hem heeft bevestigd.
      syncStatus: 'pending',
      gebruikerId,
    });
    const [create] = nooitVerstuurd(id);
    if (!oud.has(id)) await zetInRij(id, 'create', volledig);
    else if (create) await wachtrij.put({ ...create, data: JSON.stringify(volledig) });
    else await zetInRij(id, 'update', inhoud);
  }

  await tx.done;
  meldWachtrijWijziging();
  void syncManager.processSyncQueue();
}

function zelfdeInhoud(a: Annotation, b: Annotation): boolean {
  return JSON.stringify(inhoudVan(a)) === JSON.stringify(inhoudVan(b));
}

// =============================================================================
// Annotaties laden
// =============================================================================

export interface LokaleStand {
  /** Alles wat van deze bladzijde op het apparaat staat. */
  alles: Annotation[];
  /** Ids waarvan de lokale versie voorgaat op die van de server. */
  gaatVoor: Set<string>;
  /** Ids die zijn weggehaald terwijl de server dat nog niet weet. */
  verwijderd: Set<string>;
}

/**
 * Wat er lokaal van een bladzijde bekend is. Lees dit vóór het verzoek aan de
 * server: wordt een wijziging tijdens dat verzoek verstuurd, dan is hij daarna
 * uit de rij verdwenen terwijl het antwoord hem nog niet kent.
 */
export async function leesLokaleStand(musicPieceId: string, pageNumber: number): Promise<LokaleStand> {
  const tx = (await getDB()).transaction(['annotations', 'syncQueue']);
  const [annotaties, rij] = await Promise.all([
    tx.objectStore('annotations').index('by-musicPiece').getAll(musicPieceId),
    tx.objectStore('syncQueue').index('by-createdAt').getAll(),
  ]);

  const gaatVoor = new Set<string>();
  const verwijderd = new Set<string>();
  for (const item of rij) {
    if (item.entityType !== 'annotation' || !isVanHuidigeGebruiker(item)) continue;
    // De laatste wijziging telt: gummen en daarna ongedaan maken is "staat er".
    (item.action === 'delete' ? gaatVoor : verwijderd).delete(item.entityId);
    (item.action === 'delete' ? verwijderd : gaatVoor).add(item.entityId);
  }

  const alles: Annotation[] = [];
  for (const { version: _v, lastModified, syncStatus, gebruikerId, ...annotatie } of annotaties) {
    if (annotatie.pageNumber !== pageNumber || !isVanHuidigeGebruiker({ gebruikerId })) continue;
    if (verwijderd.has(annotatie.id)) continue;
    // Afgekeurd werk staat nergens anders meer; dat moet zichtbaar blijven.
    if (syncStatus === 'rejected' || syncStatus === 'conflict') gaatVoor.add(annotatie.id);
    alles.push({
      ...annotatie,
      data: JSON.parse(annotatie.data),
      isOwn: true,
      createdAt: lastModified,
      updatedAt: lastModified,
    });
  }
  return { alles, gaatVoor, verwijderd };
}

/**
 * Het antwoord van de server, met daarover wat hij nog niet weet.
 *
 * Zonder antwoord, of zonder verbinding, doet alles mee wat er lokaal staat: een
 * antwoord zonder verbinding komt uit de cache van de service worker en kan
 * ouder zijn dan wat hier is getekend.
 */
export function legLokaalOver(server: Annotation[] | null, lokaal: LokaleStand): Annotation[] {
  const lokaalPerId = new Map(lokaal.alles.map((a) => [a.id, a]));
  const basis = (server ?? []).filter((a) => !lokaal.verwijderd.has(a.id));
  const bekend = new Set(basis.map((a) => a.id));
  const allesTelt = server === null || !navigator.onLine;

  return [
    ...basis.map((a) => (lokaal.gaatVoor.has(a.id) ? (lokaalPerId.get(a.id) ?? a) : a)),
    ...lokaal.alles.filter((a) => !bekend.has(a.id) && (allesTelt || lokaal.gaatVoor.has(a.id))),
  ];
}

// =============================================================================
// Versturen
// =============================================================================

type Uitkomst = 'verwerkt' | 'later' | 'stop';

export class SyncManager {
  private isOnline = navigator.onLine;
  private lopend: Promise<void> | null = null;
  private nogEens = false;

  constructor() {
    window.addEventListener('online', () => {
      this.isOnline = true;
      void this.processSyncQueue();
    });
    window.addEventListener('offline', () => {
      this.isOnline = false;
    });
  }

  /** Verstuurt wat er wacht. Gooit niet: wat niet lukt, blijft in de rij staan. */
  async processSyncQueue(): Promise<void> {
    if (this.lopend) {
      // Er kan iets bij zijn gekomen nadat de lopende ronde de rij las.
      this.nogEens = true;
      return;
    }
    // Zonder token is er niemand ingelogd. Versturen gaf dan een 401, en die
    // stuurt de bezoeker van een openbare pagina naar het inlogscherm.
    if (!this.isOnline || !localStorage.getItem('token')) return;

    this.lopend = this.verstuurAlles().finally(() => {
      this.lopend = null;
      meldWachtrijWijziging();
    });
    await this.lopend;
  }

  private async verstuurAlles(): Promise<void> {
    /** Wat deze keer al geprobeerd is, en welke annotaties daarop wachten. */
    const geprobeerd = new Set<string>();
    const wachtOpEerdere = new Set<string>();
    const afgekeurd = new Set<string>();

    try {
      let stop = false;
      do {
        this.nogEens = false;
        for (const { id } of await (await getDB()).getAllFromIndex('syncQueue', 'by-createdAt')) {
          if (geprobeerd.has(id)) continue;
          const item = await this.neem(id, wachtOpEerdere);
          if (!item) continue;
          geprobeerd.add(id);

          try {
            await this.verstuur(item);
            await this.rondAf(item);
          } catch (fout) {
            const uitkomst = await this.verwerkFout(item, fout);
            if (uitkomst === 'verwerkt') afgekeurd.add(item.entityId);
            if (uitkomst === 'stop') {
              stop = true;
              break;
            }
            // Een latere wijziging van dezelfde annotatie mag niet inhalen: een
            // verwijdering vóór het aanmaken zou hem laten terugkomen.
            if (uitkomst === 'later') wachtOpEerdere.add(item.entityId);
          }
        }
      } while (this.nogEens && !stop);
    } catch (fout) {
      console.error('Offline wachtrij kon niet worden verwerkt:', fout);
    }

    if (afgekeurd.size > 0) showError(i18n.t('sync.afgekeurd', { count: afgekeurd.size }));
  }

  /**
   * Pakt een wijziging uit de rij om te versturen en legt vast dat dat gebeurt.
   * Dat gaat in één transactie, zodat wie intussen gumt of uitlogt niet iets
   * wegstreept dat de server wel krijgt.
   */
  private async neem(id: string, wachtOpEerdere: Set<string>): Promise<SyncQueueItem | null> {
    const tx = (await getDB()).transaction('syncQueue', 'readwrite');
    const item = await tx.store.get(id);
    const mag = item && isVanHuidigeGebruiker(item) && !wachtOpEerdere.has(item.entityId);
    if (mag) await tx.store.put({ ...item, verstuurd: true });
    await tx.done;
    return mag ? item : null;
  }

  private async verstuur(item: SyncQueueItem): Promise<void> {
    const data = item.data ? JSON.parse(item.data) : undefined;
    const method = METHODEN[item.action];

    if (item.entityType !== 'annotation') {
      const pad = PADEN[item.entityType];
      await api.request({ url: item.action === 'create' ? pad : `${pad}/${item.entityId}`, method, data });
    } else if (item.action === 'create') {
      // Met ons eigen id: zo herkent de server een herhaald verzoek.
      await api.request({ url: '/annotations/drawing', method, data: { ...data, id: item.entityId } });
    } else if (item.action === 'update') {
      await api.request({ url: `/annotations/drawing/${item.entityId}`, method, data });
    } else {
      await api.request({ url: `/annotations/${item.entityId}`, method }).catch((fout: unknown) => {
        // Al weg is ook weg.
        if (statusVan(fout) !== 404) throw fout;
      });
    }
  }

  /** De server heeft hem: uit de rij, en de annotatie is bijgewerkt. */
  private async rondAf(item: SyncQueueItem): Promise<void> {
    const tx = (await getDB()).transaction(['annotations', 'syncQueue'], 'readwrite');
    await tx.objectStore('syncQueue').delete(item.id);
    const wachtNogIets = (await tx.objectStore('syncQueue').getAll()).some((i) => i.entityId === item.entityId);
    if (!wachtNogIets) await zetStatus(tx.objectStore('annotations'), item, 'synced');
    await tx.done;
  }

  private async verwerkFout(item: SyncQueueItem, fout: unknown): Promise<Uitkomst | 'conflict'> {
    const status = statusVan(fout);
    const code = axios.isAxiosError(fout) ? fout.response?.data?.code : undefined;

    // De sessie is verlopen, of het lid moet eerst zijn wachtwoord of
    // tweestapsverificatie regelen. De api-laag stuurt al door. De wijziging
    // zelf mankeert niets en telt dus niet als mislukte poging, en de rest zou
    // op hetzelfde stuklopen.
    if (status === 401 || code === CODE_WACHTWOORD_WIJZIGEN_VERPLICHT || code === CODE_TWEESTAP_INSTELLEN_VERPLICHT) {
      return 'stop';
    }
    if (status === 409) {
      await this.handleConflict(item, fout);
      return 'conflict';
    }
    if (status !== undefined && AFKEURINGEN.includes(status)) {
      // Van andere soorten staat er geen lokale kopie; die blijft bij de conflicten.
      if (item.entityType !== 'annotation') await this.handleConflict(item, fout);
      else await this.keurAf(item);
      return 'verwerkt';
    }

    const tx = (await getDB()).transaction('syncQueue', 'readwrite');
    const huidig = await tx.store.get(item.id);
    if (huidig) await tx.store.put({ ...huidig, retryCount: huidig.retryCount + 1 });
    await tx.done;
    // Zonder antwoord is de verbinding weg, en dan heeft de rest ook geen zin.
    return axios.isAxiosError(fout) && status === undefined ? 'stop' : 'later';
  }

  /** De server wil hem niet: uit de rij, maar de tekening blijft op het apparaat. */
  private async keurAf(item: SyncQueueItem): Promise<void> {
    const tx = (await getDB()).transaction(['annotations', 'syncQueue'], 'readwrite');
    await tx.objectStore('syncQueue').delete(item.id);
    await zetStatus(tx.objectStore('annotations'), item, 'rejected');
    await tx.done;
  }

  private async handleConflict(item: SyncQueueItem, error: unknown) {
    const tx = (await getDB()).transaction(['annotations', 'conflicts', 'syncQueue'], 'readwrite');
    const annotaties = tx.objectStore('annotations');
    const lokaal = item.entityType === 'annotation' ? await annotaties.get(item.entityId) : undefined;

    const conflict: ConflictRecord = {
      id: crypto.randomUUID(),
      entityType: item.entityType,
      entityId: item.entityId,
      localData: lokaal ? JSON.stringify(lokaal) : (item.data ?? '{}'),
      serverData: JSON.stringify((axios.isAxiosError(error) && error.response?.data?.serverData) || {}),
      conflictedAt: new Date().toISOString(),
      resolved: false,
    };

    await tx.objectStore('conflicts').add(conflict);
    await zetStatus(annotaties, item, 'conflict');
    await tx.objectStore('syncQueue').delete(item.id);
    await tx.done;
  }

  /** Wat de huidige gebruiker nog niet bij de server heeft. */
  async getPendingChangesCount(): Promise<number> {
    return (await (await getDB()).getAll('syncQueue')).filter(isVanHuidigeGebruiker).length;
  }

  /**
   * Probeert vóór het uitloggen de rij leeg te krijgen en zegt hoeveel er dan
   * nog wacht. Wacht nooit langer dan `maxMs` op de server: uitloggen mag niet
   * blijven hangen.
   */
  async verstuurVoorUitloggen(maxMs: number): Promise<number> {
    if ((await this.getPendingChangesCount()) === 0) return 0;
    let wekker: ReturnType<typeof setTimeout> | undefined;
    const grens = new Promise<void>((klaar) => {
      wekker = setTimeout(klaar, maxMs);
    });
    await Promise.race([this.processSyncQueue().then(() => this.lopend), grens]);
    clearTimeout(wekker);
    return this.getPendingChangesCount();
  }
}

function statusVan(fout: unknown): number | undefined {
  return axios.isAxiosError(fout) ? fout.response?.status : undefined;
}

/** Zet de status van een bestaande annotatie; maakt nooit een nieuw record aan. */
async function zetStatus(
  annotaties: {
    get(id: string): Promise<OfflineAnnotation | undefined>;
    put(waarde: OfflineAnnotation): Promise<unknown>;
  },
  item: SyncQueueItem,
  syncStatus: OfflineAnnotation['syncStatus'],
): Promise<void> {
  if (item.entityType !== 'annotation') return;
  const huidig = await annotaties.get(item.entityId);
  if (huidig) await annotaties.put({ ...huidig, syncStatus });
}

export const syncManager = new SyncManager();
