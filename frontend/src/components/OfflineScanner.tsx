import { useState, useEffect, useCallback, useRef, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { showSuccess, showError, toast } from '../utils/toast';
import { Icon } from './Icon';
import { isIndexedDBAvailable } from '../lib/offlineStorage';
import {
  getOfflineTickets,
  syncOfflineScans,
  type OfflineTicket,
  type OfflineScanWaarschuwing,
} from '../api/ticket-scanning';
import { validateTicket } from '../api/tickets';

// De voorraad kwam eerder in twee vormen voor: één hier en één in
// api/ticket-scanning.ts. Toen de server minder velden ging meesturen liep dat
// meteen uit elkaar, en de scanner leek velden te tonen die er niet meer waren.
// Er is nu één beschrijving; deze re-export houdt de bestaande invoer werkend.
export type { OfflineTicket };

export interface OfflineScannerProps {
  concertId: string;
  onScanComplete?: (result: ScanResult) => void;
}

export interface ScanResult {
  valid: boolean;
  status: 'valid' | 'used' | 'not_found' | 'offline_valid' | 'offline_already_used';
  ticket?: OfflineTicket;
  message: string;
}

interface OfflineScan {
  id: string;
  qrCode: string;
  scannedAt: string;
  result: string;
  synced: boolean;
}

/**
 * Vanaf wanneer een opgehaalde voorraad als verouderd geldt.
 *
 * Er wordt niets geweigerd als die grens voorbij is: aan de deur is een oude
 * lijst altijd beter dan geen lijst. Er staat alleen een melding bij, want een
 * kaart die ná het ophalen is verkocht staat er niet in en wordt dan onterecht
 * als onbekend afgewezen.
 */
const VOORRAAD_HOUDBAAR_MS = 24 * 60 * 60 * 1000;

const DB_NAME = 'harmonie-offline-scanner';
const DB_VERSION = 1;
const TICKETS_STORE = 'tickets';
const SCANS_STORE = 'scans';

export function OfflineScanner({ concertId, onScanComplete }: OfflineScannerProps) {
  const { t } = useTranslation();
  const scanVeldId = useId();
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [tickets, setTickets] = useState<OfflineTicket[]>([]);
  const [pendingScans, setPendingScans] = useState<OfflineScan[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [scanInput, setScanInput] = useState('');
  const [opslagOnbruikbaar, setOpslagOnbruikbaar] = useState(false);
  // De botsingen die de server bij het nasturen terugmeldde. Ze blijven op het
  // scherm staan in plaats van als melding voorbij te schieten: iemand moet ze
  // ná afloop nog kunnen nalopen.
  const [scanBotsingen, setScanBotsingen] = useState<OfflineScanWaarschuwing[]>([]);
  const [voorraadVerouderd, setVoorraadVerouderd] = useState(false);
  const dbRef = useRef<IDBDatabase | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Initialize IndexedDB
  useEffect(() => {
    // In een browser waar de opslag geblokkeerd is - privémodus, of
    // sitegegevens uitgezet - bestaat `indexedDB` niet. Zonder deze controle
    // klapt de regel hieronder en verdwijnt de hele scanner van het scherm.
    // Juist deze knop wordt aan de deur gebruikt, vaak op een geleende
    // telefoon, dus dat is precies het verkeerde moment.
    if (!isIndexedDBAvailable()) {
      setOpslagOnbruikbaar(true);
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      // Sommige browsers hebben `indexedDB` wél, maar laten `open` alsnog
      // struikelen als de gebruiker opslag heeft geweigerd.
      setOpslagOnbruikbaar(true);
      return;
    }

    request.onerror = () => {
      // Dit bleef eerder bij een regel in de console. Op het scherm was er dan
      // niets aan de hand, terwijl de scanner geen enkele kaart meer kende en
      // dus elke bezoeker aan de deur afwees.
      setOpslagOnbruikbaar(true);
    };

    request.onsuccess = () => {
      dbRef.current = request.result;
      setOpslagOnbruikbaar(false);
      loadOfflineData();
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains(TICKETS_STORE)) {
        const ticketsStore = db.createObjectStore(TICKETS_STORE, { keyPath: 'qrCode' });
        ticketsStore.createIndex('concertId', 'concertId', { unique: false });
      }

      if (!db.objectStoreNames.contains(SCANS_STORE)) {
        const scansStore = db.createObjectStore(SCANS_STORE, { keyPath: 'id' });
        scansStore.createIndex('synced', 'synced', { unique: false });
      }
    };

    return () => {
      dbRef.current?.close();
    };
  }, []);

  // Monitor online status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showSuccess(t('offlineScanner.backOnline'));
    };
    const handleOffline = () => {
      setIsOnline(false);
      toast(t('offlineScanner.nowOffline'), { icon: <Icon name="wifiOff" size={16} /> });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [t]);

  /**
   * Bepaalt of de opgehaalde lijst te oud is om nog op te vertrouwen.
   *
   * Er wordt niets geblokkeerd als dat zo is: aan de deur is een oude lijst
   * beter dan geen lijst. Er komt alleen een melding bij, want een kaart die ná
   * het ophalen is verkocht staat er niet in en wordt dan onterecht geweigerd.
   */
  const beoordeelVoorraad = useCallback((samengesteldOp: string | null) => {
    setVoorraadVerouderd(!!samengesteldOp && Date.now() - new Date(samengesteldOp).getTime() > VOORRAAD_HOUDBAAR_MS);
  }, []);

  // De scanner staat een hele avond open en de lijst wordt intussen vanzelf
  // ouder. Zonder deze tikker verschijnt de melding pas bij de eerstvolgende
  // keer dat er iets anders verandert - op een rustig moment een half uur later.
  useEffect(() => {
    const tikker = setInterval(() => beoordeelVoorraad(lastSync), 60 * 1000);
    return () => clearInterval(tikker);
  }, [lastSync, beoordeelVoorraad]);

  const loadOfflineData = useCallback(() => {
    if (!dbRef.current) return;

    const ticketsTx = dbRef.current.transaction(TICKETS_STORE, 'readonly');
    const ticketsStore = ticketsTx.objectStore(TICKETS_STORE);
    const ticketsIndex = ticketsStore.index('concertId');
    const ticketsRequest = ticketsIndex.getAll(concertId);

    ticketsRequest.onsuccess = () => {
      setTickets(ticketsRequest.result);
    };

    const scansTx = dbRef.current.transaction(SCANS_STORE, 'readonly');
    const scansStore = scansTx.objectStore(SCANS_STORE);
    const scansRequest = scansStore.getAll();

    scansRequest.onsuccess = () => {
      // Filter to only unsynced scans
      const unsynced = scansRequest.result.filter((scan: OfflineScan) => !scan.synced);
      setPendingScans(unsynced);
    };

    const storedLastSync = localStorage.getItem(`offline-scanner-last-sync-${concertId}`);
    if (storedLastSync) {
      setLastSync(storedLastSync);
      beoordeelVoorraad(storedLastSync);
    }
  }, [concertId, beoordeelVoorraad]);

  const downloadTickets = async () => {
    if (!isOnline) {
      showError(t('offlineScanner.needOnlineToDownload'));
      return;
    }

    setIsDownloading(true);
    try {
      const data = await getOfflineTickets(concertId);

      if (!dbRef.current) throw new Error('Database not initialized');

      const tx = dbRef.current.transaction(TICKETS_STORE, 'readwrite');
      const store = tx.objectStore(TICKETS_STORE);

      const index = store.index('concertId');
      const existingRequest = index.openCursor(IDBKeyRange.only(concertId));

      existingRequest.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest).result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };

      for (const ticket of data.tickets) {
        store.put({ ...ticket, concertId });
      }

      tx.oncomplete = () => {
        // Het tijdstip komt van de server en niet van deze telefoon. De
        // waarschuwing over een verouderde voorraad hangt er rechtstreeks aan,
        // en een geleende telefoon met een verkeerd ingestelde klok zou die
        // waarschuwing anders altijd of nooit laten zien.
        const samengesteldOp = data.generatedAt ?? new Date().toISOString();
        localStorage.setItem(`offline-scanner-last-sync-${concertId}`, samengesteldOp);
        setLastSync(samengesteldOp);
        beoordeelVoorraad(samengesteldOp);
        setTickets(data.tickets);
        showSuccess(t('offlineScanner.downloadComplete', { count: data.tickets.length }));
      };
    } catch (error) {
      console.error('Download error:', error);
      showError(t('offlineScanner.downloadFailed'));
    } finally {
      setIsDownloading(false);
    }
  };

  const validateTicketOffline = (qrCode: string): ScanResult => {
    const ticket = tickets.find((t) => t.qrCode === qrCode);

    if (!ticket) {
      return { valid: false, status: 'not_found', message: t('offlineScanner.ticketNotFound') };
    }

    if (ticket.status === 'used') {
      return {
        valid: false,
        status: 'offline_already_used',
        ticket,
        message: t('offlineScanner.alreadyUsed', { time: ticket.usedAt }),
      };
    }

    return { valid: true, status: 'offline_valid', ticket, message: t('offlineScanner.validTicket') };
  };

  const markTicketUsedLocally = (qrCode: string) => {
    if (!dbRef.current) return;

    const tx = dbRef.current.transaction(TICKETS_STORE, 'readwrite');
    const store = tx.objectStore(TICKETS_STORE);
    const request = store.get(qrCode);

    request.onsuccess = () => {
      const ticket = request.result;
      if (ticket) {
        ticket.status = 'used';
        ticket.usedAt = new Date().toISOString();
        store.put(ticket);

        setTickets((prev) =>
          prev.map((t) => (t.qrCode === qrCode ? { ...t, status: 'used' as const, usedAt: ticket.usedAt } : t)),
        );
      }
    };
  };

  const queueScan = (qrCode: string, result: string) => {
    if (!dbRef.current) return;

    const scan: OfflineScan = {
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      qrCode,
      scannedAt: new Date().toISOString(),
      result,
      synced: false,
    };

    const tx = dbRef.current.transaction(SCANS_STORE, 'readwrite');
    const store = tx.objectStore(SCANS_STORE);
    store.add(scan);

    setPendingScans((prev) => [...prev, scan]);
  };

  const handleScan = async (qrCode: string) => {
    const cleanCode = qrCode.trim().toUpperCase();
    if (!cleanCode) return;

    let result: ScanResult;

    if (isOnline) {
      try {
        // Dit deed twee aanroepen: '/tickets/validate' om te controleren en
        // '/tickets/scan' om af te stempelen. Geen van beide bestaat aan de
        // serverkant. De route die er wél is, POST /tickets/:code/validate,
        // doet allebei in één keer - controleren en meteen als gebruikt
        // markeren - dus die tweede aanroep is niet alleen overbodig, hij was
        // er nooit.
        //
        // Daar kwam bij dat `response.ok` niet gecontroleerd werd: het
        // antwoord van de 404 werd uitgelezen alsof het een scanuitslag was,
        // en de persoon aan de deur kreeg een lége foutmelding. Er werd ook
        // geen fout gegooid, dus de terugval hieronder sloeg over - terwijl
        // die er juist is voor een wegvallend netwerk.
        const data = await validateTicket(cleanCode, concertId);
        result = {
          valid: data.valid,
          // De server kent meer uitkomsten dan dit scherm toont; wat hier niet
          // bij past valt terug op "niet gevonden", zoals voorheen ook gebeurde
          // voor alles wat geen 'valid' of 'used' was.
          status: data.status === 'valid' || data.status === 'used' ? data.status : 'not_found',
          // Alleen wat dit scherm gebruikt. De server stuurt online meer mee -
          // naam van de koper, kaartsoort - maar dat wordt hier nergens
          // getoond, en het zou via de offline-voorraad op het apparaat
          // achterblijven.
          ticket: data.ticket
            ? {
                qrCode: data.ticket.code,
                status: data.ticket.usedAt ? 'used' : 'valid',
                usedAt: data.ticket.usedAt,
              }
            : undefined,
          message: data.message,
        };
      } catch {
        result = validateTicketOffline(cleanCode);
        // Alleen een kaart die de offline-controle goedkeurde gaat lokaal op
        // 'gebruikt'. Deze tak deed dat eerder ook bij een onbekende of al
        // gebruikte kaart, anders dan de offline tak hieronder: het tijdstip
        // van de eerste scan werd dan overschreven door dat van de weigering,
        // en daarmee was niet meer te zien wanneer de bezoeker echt binnenkwam.
        if (result.valid) {
          markTicketUsedLocally(cleanCode);
        }
        queueScan(cleanCode, result.status);
      }
    } else {
      result = validateTicketOffline(cleanCode);
      if (result.valid) {
        markTicketUsedLocally(cleanCode);
        queueScan(cleanCode, 'offline_valid');
      } else {
        queueScan(cleanCode, result.status);
      }
    }

    if (result.valid) {
      showSuccess(result.message);
    } else {
      showError(result.message);
    }

    onScanComplete?.(result);
    setScanInput('');
    inputRef.current?.focus();
  };

  const syncPendingScans = async () => {
    if (!isOnline || pendingScans.length === 0) return;

    setIsSyncing(true);
    try {
      const uitslag = await syncOfflineScans(concertId, pendingScans);

      // Botsingen blijven staan tot de volgende poging. Ze zijn geen fout: de
      // scan is verwerkt, maar een tweede scanner was er eerder of later bij,
      // en dat hoort iemand ná afloop te kunnen nakijken.
      setScanBotsingen(uitslag?.warnings ?? []);

      if (dbRef.current) {
        const tx = dbRef.current.transaction(SCANS_STORE, 'readwrite');
        const store = tx.objectStore(SCANS_STORE);

        for (const scan of pendingScans) {
          const request = store.get(scan.id);
          request.onsuccess = () => {
            const s = request.result;
            if (s) {
              s.synced = true;
              store.put(s);
            }
          };
        }
      }

      setPendingScans([]);
      showSuccess(t('offlineScanner.syncComplete'));
    } catch (error) {
      console.error('Sync error:', error);
      showError(t('offlineScanner.syncFailed'));
    } finally {
      setIsSyncing(false);
    }
  };

  const handleInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleScan(scanInput);
  };

  const validTickets = tickets.filter((t) => t.status === 'valid').length;
  const usedTickets = tickets.filter((t) => t.status === 'used').length;

  const voorraadSamengesteldOp = lastSync ? new Date(lastSync) : null;

  const tijdstip = (moment?: string) => (moment ? new Date(moment).toLocaleString() : '?');

  const botsingTekst = (botsing: OfflineScanWaarschuwing): string => {
    switch (botsing.reason) {
      case 'earlier_scan_kept':
        return t('offlineScanner.conflictKeptEarlier', { code: botsing.code, time: tijdstip(botsing.keptScanAt) });
      case 'offline_scan_kept':
        return t('offlineScanner.conflictOfflineKept', { code: botsing.code, time: tijdstip(botsing.keptScanAt) });
      case 'refused_offline':
        return t('offlineScanner.conflictRefusedOffline', { code: botsing.code });
      default:
        return t('offlineScanner.conflictNotProcessed', { code: botsing.code, reason: botsing.message });
    }
  };

  return (
    <div className="offline-scanner card">
      <div className="card-body">
        <div className="flex justify-between items-center mb-4">
          <h3>{t('offlineScanner.title')}</h3>
          <div className={`status-badge ${isOnline ? 'online' : 'offline'}`}>
            <span className="status-dot" />
            {isOnline ? t('offlineScanner.online') : t('offlineScanner.offline')}
          </div>
        </div>

        {opslagOnbruikbaar && (
          <div className="alert alert-danger mb-4" role="alert">
            {t('offlineScanner.storageUnavailable')}
          </div>
        )}

        {voorraadVerouderd && voorraadSamengesteldOp && (
          <div className="alert alert-warning mb-4">
            {t('offlineScanner.stockStale', { time: voorraadSamengesteldOp.toLocaleString() })}
          </div>
        )}

        <div className="scanner-stats grid grid-cols-3 gap-4 mb-4">
          <div className="stat-card">
            <div className="stat-value">{tickets.length}</div>
            <div className="stat-label">{t('offlineScanner.downloaded')}</div>
          </div>
          <div className="stat-card">
            <div className="stat-value text-success">{validTickets}</div>
            <div className="stat-label">{t('offlineScanner.valid')}</div>
          </div>
          <div className="stat-card">
            <div className="stat-value text-warning">{usedTickets}</div>
            <div className="stat-label">{t('offlineScanner.used')}</div>
          </div>
        </div>

        <form onSubmit={handleInputSubmit} className="mb-4">
          {/* Met de hand gekoppeld: veld en knop staan samen in een eigen
              omhulsel onder het label, dus FormField past hier niet. */}
          <div className="form-group">
            <label className="form-label" htmlFor={scanVeldId}>
              {t('offlineScanner.scanOrEnter')}
            </label>
            <div className="flex gap-2">
              <input
                id={scanVeldId}
                ref={inputRef}
                type="text"
                className="form-control"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder={t('offlineScanner.ticketCode')}
                autoFocus
              />
              <button type="submit" className="btn btn-primary">
                {t('offlineScanner.validate')}
              </button>
            </div>
          </div>
        </form>

        {pendingScans.length > 0 && (
          <div className="alert alert-warning mb-4">
            <div className="flex justify-between items-center">
              <span>{t('offlineScanner.pendingScans', { count: pendingScans.length })}</span>
              <button className="btn btn-sm btn-warning" onClick={syncPendingScans} disabled={!isOnline || isSyncing}>
                {isSyncing ? t('common.loading') : t('offlineScanner.syncNow')}
              </button>
            </div>
          </div>
        )}

        {scanBotsingen.length > 0 && (
          <div className="alert alert-warning mb-4">
            <div className="flex justify-between items-center mb-2">
              <strong>{t('offlineScanner.conflictsTitle', { count: scanBotsingen.length })}</strong>
              <button className="btn btn-sm btn-outline" onClick={() => setScanBotsingen([])}>
                {t('common.close')}
              </button>
            </div>
            <ul className="mb-0">
              {scanBotsingen.map((botsing) => (
                <li key={botsing.id}>{botsingTekst(botsing)}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex gap-2">
          <button className="btn btn-outline flex-1" onClick={downloadTickets} disabled={!isOnline || isDownloading}>
            {isDownloading ? t('common.loading') : t('offlineScanner.downloadTickets')}
          </button>
        </div>

        {lastSync && (
          <p className="text-muted text-sm mt-2">
            {t('offlineScanner.lastSync')}: {new Date(lastSync).toLocaleString()}
          </p>
        )}
      </div>

      <style>{`
                .status-badge {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    padding: 0.25rem 0.75rem;
                    border-radius: 9999px;
                    font-size: 0.875rem;
                    font-weight: 500;
                }
                .status-badge.online {
                    background: rgba(34, 197, 94, 0.1);
                    color: #22c55e;
                }
                .status-badge.offline {
                    background: rgba(239, 68, 68, 0.1);
                    color: #ef4444;
                }
                .status-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    background: currentColor;
                }
                .stat-card {
                    background: var(--background);
                    padding: 1rem;
                    border-radius: 0.5rem;
                    text-align: center;
                }
                .stat-value {
                    font-size: 1.5rem;
                    font-weight: 700;
                }
                .stat-label {
                    font-size: 0.75rem;
                    color: var(--text-light);
                }
            `}</style>
    </div>
  );
}

export default OfflineScanner;
