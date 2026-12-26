import api from './client';

export interface BackupInfo {
  database: { size: number; sizeFormatted: string };
  pdfFiles: { count: number; size: number; sizeFormatted: string };
  mp3Files: { count: number; size: number; sizeFormatted: string };
  /** Profielfoto's, logo's, opnames, MusicXML en bijlagen. Ontbreekt bij een oudere server. */
  otherFiles?: { count: number; size: number; sizeFormatted: string };
  total: { size: number; sizeFormatted: string };
  /**
   * Of de download versleuteld is (ENCRYPTION_SECRET staat op de server). Dan
   * is het een `.zip.enc` die alleen terug kan op een installatie met dezelfde
   * sleutel. Ontbreekt bij een oudere server.
   */
  encrypted?: boolean;
}

export const getBackupInfo = async (): Promise<BackupInfo> => {
  const { data } = await api.get('/backup/info');
  return data;
};

export const downloadBackup = async (): Promise<void> => {
  const response = await api.get('/backup', {
    responseType: 'blob',
    // Geen tijdslimiet: die geldt voor de hele download, en met de standaard
    // van 15 seconden brak elke wat grotere reservekopie halverwege af.
    timeout: 0,
  });

  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;

  const contentDisposition = response.headers['content-disposition'];
  // Zonder bruikbare kopregel: een versleutelde kopie komt als
  // application/octet-stream, een gewone als application/zip.
  const versleuteld = String(response.headers['content-type'] ?? '').includes('octet-stream');
  let filename = `harmonie-backup-${new Date().toISOString().slice(0, 10)}.zip${versleuteld ? '.enc' : ''}`;
  if (contentDisposition) {
    const match = contentDisposition.match(/filename="(.+)"/);
    if (match) filename = match[1];
  }

  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

/**
 * De gegevens van de eigen vereniging als ZIP (GET /backup/vereniging): per
 * tabel een JSON-bestand en de bijbehorende bestanden, zonder geheimen. Voor
 * de beheerder van de vereniging; terugzetten kan hiermee niet.
 */
export const downloadVerenigingsExport = async (): Promise<void> => {
  const response = await api.get('/backup/vereniging', { responseType: 'blob', timeout: 300000 });

  const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  const kop = String(response.headers['content-disposition'] ?? '');
  const naam = kop.match(/filename="(.+)"/)?.[1] ?? `tutti-vereniging-${new Date().toISOString().slice(0, 10)}.zip`;
  link.setAttribute('download', naam);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

export const restoreBackup = async (file: File): Promise<void> => {
  const formData = new FormData();
  formData.append('backup', file);
  await api.post('/backup/restore', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0, // hoe lang het duurt hangt af van de verbinding, zie downloadBackup
  });
};
