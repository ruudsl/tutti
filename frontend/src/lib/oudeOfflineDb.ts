/**
 * Eenmalig overzetten van de oude offline database.
 *
 * Tot december 2026 stonden annotaties, wachtrij en conflicten in een aparte
 * database, 'HarmonieOfflineDB'. Op apparaten van gebruikers kan daar nog werk
 * in staan dat nooit is verstuurd. Dat gaat hier naar de gewone offline opslag;
 * pas als het daar vaststaat, wordt de oude database verwijderd.
 *
 * De andere tabellen (musicPieces, rehearsals, practiceLogs) werden door niets
 * gevuld en gaan niet mee.
 *
 * Dit bestand kan weg zodra er redelijkerwijs geen apparaat meer is dat de
 * oude versie van de app als laatste heeft gedraaid.
 */

import { openDB, deleteDB, type IDBPDatabase } from 'idb';
import type { ConflictRecord, HarmonieDBSchema, OfflineAnnotation, SyncQueueItem } from './offlineStorage';

const OUDE_NAAM = 'HarmonieOfflineDB';

/**
 * Opent de oude database, of geeft null als hij niet bestaat.
 *
 * Zonder versienummer krijg je de versie die er staat. Bestaat de database
 * niet, dan zou de browser hem nu aanmaken; dat breekt de upgrade af.
 */
async function openOudeDatabase(): Promise<IDBPDatabase | null> {
  let bestaatNiet = false;
  try {
    return await openDB(OUDE_NAAM, undefined, {
      upgrade(_db, oudeVersie, _nieuweVersie, tx) {
        if (oudeVersie !== 0) return;
        bestaatNiet = true;
        tx.done.catch(() => undefined);
        tx.abort();
      },
    });
  } catch (fout) {
    if (bestaatNiet) return null;
    throw fout;
  }
}

/**
 * Bewust niet afgewacht: zolang een ander tabblad de oude database open heeft,
 * blijft de verwijdering hangen, en daar mag de app niet op wachten.
 */
function verwijderOudeDatabase(): void {
  deleteDB(OUDE_NAAM).catch((fout: unknown) => {
    console.error('Oude offline database kon niet worden verwijderd:', fout);
  });
}

/**
 * Zet het werk uit de oude database over naar `db`.
 *
 * Alles gaat in één transactie: mislukt er iets, dan staat er in de nieuwe
 * database niets en blijft de oude ongemoeid voor een volgende poging.
 */
export async function zetOudeDatabaseOver(db: IDBPDatabase<HarmonieDBSchema>): Promise<void> {
  const oud = await openOudeDatabase();
  if (!oud) return;

  let annotaties: OfflineAnnotation[];
  let wachtrij: SyncQueueItem[];
  let conflicten: ConflictRecord[];
  try {
    const lees = async (naam: string) => (oud.objectStoreNames.contains(naam) ? oud.getAll(naam) : []);
    [annotaties, wachtrij, conflicten] = await Promise.all([lees('annotations'), lees('syncQueue'), lees('conflicts')]);
  } finally {
    oud.close();
  }

  // 'strict': pas klaar als het op schijf staat, want hierna gaat het origineel weg.
  const tx = db.transaction(['annotations', 'syncQueue', 'conflicts', 'overgezet'], 'readwrite', {
    durability: 'strict',
  });
  tx.done.catch(() => undefined); // de fout komt hieronder al naar buiten
  try {
    for (const annotatie of annotaties) {
      const store = tx.objectStore('annotations');
      if (!(await store.get(annotatie.id))) await store.put(annotatie);
    }
    for (const conflict of conflicten) {
      const store = tx.objectStore('conflicts');
      if (!(await store.get(conflict.id))) await store.put(conflict);
    }
    for (const item of wachtrij) {
      // Lukt het verwijderen van de oude database niet, dan komen we hier bij
      // de volgende start weer. Wat al is overgezet kan dan al zijn verstuurd
      // en uit de rij zijn; nog eens toevoegen zou het dubbel versturen.
      const overgezet = tx.objectStore('overgezet');
      if (await overgezet.get(item.id)) continue;
      await tx.objectStore('syncQueue').put(item);
      await overgezet.put({ id: item.id });
    }
    await tx.done;
  } catch (fout) {
    try {
      tx.abort();
    } catch {
      // Al afgebroken door de fout zelf.
    }
    throw fout;
  }

  verwijderOudeDatabase();
}

/** Wist de oude database, ook als er nog niets van is overgezet. */
export async function wisOudeDatabase(): Promise<void> {
  const oud = await openOudeDatabase();
  if (!oud) return;

  try {
    // Eerst leegmaken: verwijderen kan blijven hangen op een ander tabblad.
    const namen = [...oud.objectStoreNames];
    if (namen.length > 0) {
      const tx = oud.transaction(namen, 'readwrite');
      await Promise.all([...namen.map((naam) => tx.objectStore(naam).clear()), tx.done]);
    }
  } finally {
    oud.close();
    verwijderOudeDatabase();
  }
}
