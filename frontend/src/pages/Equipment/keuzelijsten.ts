/** Keuzelijsten, kleuren en kleine hulpjes voor het apparatuurbeheer. */

import type {
  EquipmentCondition,
  EquipmentDamageSeverity,
  EquipmentMaintenanceType,
  EquipmentStatus,
  EquipmentType,
} from '../../types';

// De waarden hieronder zijn de enums uit backend/src/routes/equipment.ts. Een
// waarde die daar niet staat geeft bij opslaan een 400, en een filter erop
// levert altijd een lege lijst op.
export const SOORTEN: EquipmentType[] = [
  'instrument',
  'accessory',
  'audio',
  'lighting',
  'furniture',
  'transport',
  'misc',
];

export const STATUSSEN: EquipmentStatus[] = ['available', 'in_use', 'maintenance', 'repair', 'retired', 'lost', 'sold'];

export const STATEN: EquipmentCondition[] = ['new', 'excellent', 'good', 'fair', 'poor', 'broken'];

export const ONDERHOUDSSOORTEN: EquipmentMaintenanceType[] = [
  'inspection',
  'cleaning',
  'repair',
  'service',
  'calibration',
  'replacement',
];

export const ERNSTGRADEN: EquipmentDamageSeverity[] = ['minor', 'moderate', 'severe', 'unusable'];

export const STATUS_COLORS: Record<EquipmentStatus, string> = {
  available: 'badge-success',
  in_use: 'badge-warning',
  maintenance: 'badge-info',
  repair: 'badge-info',
  retired: 'badge-ghost',
  lost: 'badge-error',
  sold: 'badge-ghost',
};

export const ERNST_COLORS: Record<EquipmentDamageSeverity, string> = {
  minor: 'badge-ghost',
  moderate: 'badge-warning',
  severe: 'badge-error',
  unusable: 'badge-error',
};

/** De datum van vandaag als JJJJ-MM-DD, voor datumvelden en vergelijkingen. */
export function vandaag(): string {
  return new Date().toISOString().split('T')[0];
}

/** Lege invoer wordt `undefined`, zodat hij niet als lege tekst meegaat. */
export function tekstOfNiets(waarde: string): string | undefined {
  const bijgesneden = waarde.trim();
  return bijgesneden ? bijgesneden : undefined;
}

/** Een getalveld; leeg is `undefined`, niet 0. */
export function getalOfNiets(waarde: string): number | undefined {
  return waarde.trim() === '' ? undefined : Number(waarde);
}

/** Merk en model staan in de backend los; samen lezen ze als één regel. */
export function merkEnModel(item: { brand: string | null; model: string | null }): string {
  return [item.brand, item.model].filter(Boolean).join(' ');
}

/** Is het geplande onderhoud verstreken? `nextMaintenance` is JJJJ-MM-DD. */
export function onderhoudVerlopen(nextMaintenance: string | null): boolean {
  return !!nextMaintenance && nextMaintenance.slice(0, 10) < vandaag();
}
