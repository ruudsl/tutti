// =============================================================================
// EQUIPMENT MANAGEMENT (INSTRUMENTENBEHEER)
// =============================================================================
//
// Deze vormen volgen backend/src/routes/equipment.ts (tabel equipment_items)
// veld voor veld. De vorige versie beschreef een model dat de backend nooit
// heeft gehad (instrumentType, brandModel, yearOfManufacture, een lener direct
// op het item); de pagina las daardoor velden die altijd leeg waren.

/** Soort apparatuur; de enum uit createEquipmentSchema. */
export type EquipmentType = 'instrument' | 'accessory' | 'audio' | 'lighting' | 'furniture' | 'transport' | 'misc';

/** Status van een item. `in_use` zet de backend zelf bij een uitlening. */
export type EquipmentStatus = 'available' | 'in_use' | 'maintenance' | 'repair' | 'retired' | 'lost' | 'sold';

/** Staat van een item. Een schademelding verlaagt die in de backend. */
export type EquipmentCondition = 'new' | 'excellent' | 'good' | 'fair' | 'poor' | 'broken';

/** Soort onderhoud; de enum uit maintenanceSchema. */
export type EquipmentMaintenanceType = 'inspection' | 'cleaning' | 'repair' | 'service' | 'calibration' | 'replacement';

/** Ernst van een schademelding; de enum uit createDamageReportSchema. */
export type EquipmentDamageSeverity = 'minor' | 'moderate' | 'severe' | 'unusable';

/** Status van een uitlening; de CHECK op equipment_item_loans.status. */
export type EquipmentLoanStatus = 'active' | 'returned' | 'overdue' | 'lost';

/** Eén item zoals GET /equipment het in de lijst teruggeeft (een kale array). */
export interface Equipment {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  inventoryNumber: string | null;
  serialNumber: string | null;
  brand: string | null;
  model: string | null;
  equipmentType: EquipmentType;
  status: EquipmentStatus;
  condition: EquipmentCondition;
  location: string | null;
  isLoanable: boolean;
  currentValue: number | null;
  /** Aantal lopende uitleningen; in de praktijk 0 of 1. */
  activeLoans: number;
  imagePath: string | null;
}

/** Een uitlening zoals GET /equipment/:id haar in `loans` meestuurt. */
export interface EquipmentLoan {
  id: string;
  userId: string;
  userName: string;
  checkoutDate: string;
  expectedReturnDate: string | null;
  actualReturnDate: string | null;
  status: EquipmentLoanStatus;
}

/** Een onderhoudsregel zoals GET /equipment/:id hem in `maintenance` meestuurt. */
export interface EquipmentMaintenance {
  id: string;
  maintenanceType: EquipmentMaintenanceType;
  description: string;
  performedDate: string;
  performedByName: string | null;
  cost: number | null;
}

/**
 * Eén item met geschiedenis, zoals GET /equipment/:id het teruggeeft.
 *
 * Schademeldingen zitten er niet in; die komen van GET /equipment/:id/damage.
 * Het onderhoudsinterval wordt wel opgeslagen maar niet teruggegeven.
 */
export interface EquipmentDetail {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  inventoryNumber: string | null;
  serialNumber: string | null;
  brand: string | null;
  model: string | null;
  equipmentType: EquipmentType;
  status: EquipmentStatus;
  condition: EquipmentCondition;
  location: string | null;
  storageLocation: string | null;
  purchaseDate: string | null;
  purchasePrice: number | null;
  currentValue: number | null;
  warrantyExpiry: string | null;
  lastMaintenance: string | null;
  nextMaintenance: string | null;
  isLoanable: boolean;
  requiresTraining: boolean;
  imagePath: string | null;
  notes: string | null;
  createdAt: string;
  loans: EquipmentLoan[];
  maintenance: EquipmentMaintenance[];
}

/** Een schademelding zoals GET /equipment/:id/damage haar teruggeeft. */
export interface EquipmentDamageLog {
  id: string;
  description: string;
  severity: EquipmentDamageSeverity;
  photos: string[];
  repairCost: number | null;
  /** Gezet zodra de schade als gerepareerd is gemarkeerd; anders null. */
  repairedAt: string | null;
  repairedBy: string | null;
  repairedByName: string | null;
  notes: string | null;
  reportedBy: string | null;
  reportedByName: string | null;
  createdAt: string;
}

/** Een categorie zoals GET /equipment/categories haar teruggeeft. */
export interface EquipmentCategory {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  parentName: string | null;
  color: string | null;
  icon: string | null;
  sortOrder: number | null;
  itemCount: number;
}
