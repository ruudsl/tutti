// =============================================================================
// INSTRUMENT ASSET MANAGEMENT TYPES
// =============================================================================

/**
 * Category of musical instrument.
 */
export type AssetCategory = 'woodwind' | 'brass' | 'percussion' | 'strings' | 'keyboard' | 'accessories' | 'other';

/**
 * Current status of an instrument asset.
 */
export type AssetStatus = 'available' | 'on_loan' | 'in_repair' | 'in_storage' | 'written_off' | 'sold' | 'lost';

/**
 * Physical condition of an instrument.
 */
export type AssetCondition = 'excellent' | 'good' | 'fair' | 'poor' | 'damaged' | 'needs_repair';

/**
 * Priority level for repair requests.
 */
export type RepairPriority = 'low' | 'normal' | 'high' | 'urgent';

/**
 * Status of a repair request.
 */
export type RepairStatus = 'pending' | 'approved' | 'in_progress' | 'completed' | 'cancelled';

/**
 * Status of an instrument loan.
 */
export type LoanStatus = 'active' | 'returned' | 'overdue' | 'cancelled';

/**
 * Type of instrument valuation.
 */
export type ValuationType = 'purchase' | 'insurance' | 'sale' | 'appraisal' | 'depreciation';

/**
 * Type of repair work.
 */
export type RepairType = 'preventive' | 'corrective' | 'emergency' | 'overhaul' | 'cleaning';

/**
 * Type of instrument loan.
 */
export type LoanType = 'standard' | 'trial' | 'long_term' | 'performance';

/**
 * Type of document attached to an instrument.
 */
export type DocumentType =
  'manual' | 'warranty' | 'certificate' | 'invoice' | 'photo' | 'contract' | 'appraisal' | 'other';

/**
 * Type of insurance policy.
 */
export type InsurancePolicyType = 'all_risk' | 'theft' | 'damage' | 'comprehensive';

/**
 * Type of insurance coverage.
 */
export type InsuranceCoverageType = 'individual' | 'collective' | 'blanket';

/**
 * Type of insurance incident.
 */
export type IncidentType = 'theft' | 'damage' | 'loss' | 'fire' | 'water' | 'vandalism' | 'accident' | 'other';

/**
 * Status of an insurance claim.
 */
export type ClaimStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'paid' | 'closed';

/**
 * Complete instrument asset record.
 * @property id - Unique identifier
 * @property name - Display name for the instrument
 * @property instrumentType - Type of instrument
 * @property category - Instrument category
 * @property brand - Manufacturer brand
 * @property model - Model name/number
 * @property serialNumber - Manufacturer serial number
 * @property barcode - Internal barcode/asset tag
 * @property yearManufactured - Year of manufacture
 * @property countryOfOrigin - Country where manufactured
 * @property color - Instrument color
 * @property material - Primary material
 * @property weightKg - Weight in kilograms
 * @property dimensions - Dimension string
 * @property purchaseDate - Date acquired
 * @property purchasePrice - Original purchase price
 * @property purchaseVendor - Vendor purchased from
 * @property currentValue - Current estimated value
 * @property replacementValue - Cost to replace
 * @property depreciationRate - Annual depreciation percentage
 * @property status - Current availability status
 * @property condition - Physical condition
 * @property location - Current location
 * @property storageLocation - Storage location when not in use
 * @property assignedToUserId - Currently assigned user
 * @property assignedDate - Date assigned
 * @property expectedReturnDate - Expected return date
 * @property maintenanceIntervalMonths - Maintenance schedule
 * @property lastMaintenanceDate - Last maintenance performed
 * @property nextMaintenanceDue - Next scheduled maintenance
 * @property maintenanceNotes - Maintenance instructions
 * @property insurancePolicyId - Linked insurance policy
 * @property photoUrls - Photos of the instrument
 * @property tags - Categorization tags
 * @property notes - General notes
 * @property customFields - Custom field values
 * @property createdAt - Record creation timestamp
 * @property updatedAt - Last update timestamp
 * @property assignedUser - Currently assigned user details
 * @property isOverdue - Whether return is overdue
 */
export interface InstrumentAsset {
  id: string;
  name: string;
  instrumentType: string;
  category: AssetCategory;
  brand?: string;
  model?: string;
  serialNumber?: string;
  barcode?: string;
  yearManufactured?: number;
  countryOfOrigin?: string;
  color?: string;
  material?: string;
  weightKg?: number;
  dimensions?: string;
  purchaseDate?: string;
  purchasePrice?: number;
  purchaseVendor?: string;
  currentValue?: number;
  replacementValue?: number;
  depreciationRate?: number;
  status: AssetStatus;
  condition: AssetCondition;
  location?: string;
  storageLocation?: string;
  assignedToUserId?: string;
  assignedDate?: string;
  expectedReturnDate?: string;
  maintenanceIntervalMonths?: number;
  lastMaintenanceDate?: string;
  nextMaintenanceDue?: string;
  maintenanceNotes?: string;
  insurancePolicyId?: string;
  photoUrls?: string[];
  tags?: string[];
  notes?: string;
  customFields?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  assignedUser?: {
    id: string;
    firstName: string;
    lastName: string;
  };
  isOverdue?: boolean;
}

/**
 * Detailed instrument asset with full history.
 * @property valuations - Valuation history
 * @property repairs - Repair history
 * @property loans - Loan history
 * @property documents - Attached documents
 * @property insurance - Current insurance policy
 */
export interface InstrumentAssetDetail extends InstrumentAsset {
  valuations: InstrumentValuation[];
  repairs: InstrumentRepairSummary[];
  loans: InstrumentLoanSummary[];
  documents: InstrumentDocumentSummary[];
  insurance?: {
    id: string;
    policyNumber: string;
    providerName: string;
    coverageAmount: number;
    endDate?: string;
  };
}

/**
 * Summary statistics for instrument assets.
 * @property total - Total number of assets
 * @property available - Assets currently available
 * @property onLoan - Assets currently on loan
 * @property inRepair - Assets currently being repaired
 * @property inStorage - Assets in storage
 * @property totalValue - Sum of current values
 * @property totalReplacementValue - Sum of replacement values
 * @property byCategory - Breakdown by category
 * @property maintenanceDueCount - Assets needing maintenance
 * @property overdueLoansCount - Overdue loans
 */
export interface InstrumentAssetSummary {
  total: number;
  available: number;
  onLoan: number;
  inRepair: number;
  inStorage: number;
  totalValue: number;
  totalReplacementValue: number;
  byCategory: { category: string; count: number; value: number }[];
  maintenanceDueCount: number;
  overdueLoansCount: number;
}

/**
 * Valuation record for an instrument.
 * @property id - Valuation ID
 * @property valuationDate - Date of valuation
 * @property valuationType - Type of valuation
 * @property valuedAmount - Assessed value
 * @property currency - Currency code
 * @property appraiserName - Appraiser's name
 * @property appraiserCompany - Appraiser's company
 * @property appraiserCredentials - Appraiser's qualifications
 * @property valuationMethod - Method used for valuation
 * @property marketComparison - Market comparison notes
 * @property conditionAtValuation - Condition at time of valuation
 * @property certificateUrl - URL to valuation certificate
 * @property notes - Additional notes
 * @property createdAt - Record creation timestamp
 */
export interface InstrumentValuation {
  id: string;
  valuationDate: string;
  valuationType: ValuationType;
  valuedAmount: number;
  currency: string;
  appraiserName?: string;
  appraiserCompany?: string;
  appraiserCredentials?: string;
  valuationMethod?: string;
  marketComparison?: string;
  conditionAtValuation?: AssetCondition;
  certificateUrl?: string;
  notes?: string;
  createdAt: string;
}

/**
 * Full repair record for an instrument.
 * @property id - Repair ID
 * @property repairType - Type of repair
 * @property priority - Repair priority
 * @property status - Current repair status
 * @property reportedDate - Date issue was reported
 * @property issueDescription - Description of the issue
 * @property diagnosis - Technician's diagnosis
 * @property repairShopName - Repair shop name
 * @property repairShopContact - Shop contact info
 * @property repairShopAddress - Shop address
 * @property technicianName - Technician's name
 * @property estimatedCost - Estimated repair cost
 * @property actualCost - Actual repair cost
 * @property partsReplaced - Parts that were replaced
 * @property laborHours - Hours of labor
 * @property estimatedCompletion - Estimated completion date
 * @property startedDate - Date work started
 * @property completedDate - Date work completed
 * @property warrantyClaimRef - Whether this is a warranty claim
 * @property insuranceClaimId - Linked insurance claim
 * @property invoiceNumber - Repair invoice number
 * @property invoiceUrl - URL to invoice
 * @property qualityRating - Rating of repair quality (1-5)
 * @property qualityNotes - Notes on repair quality
 * @property notes - Additional notes
 * @property createdAt - Record creation timestamp
 */
export interface InstrumentRepair {
  id: string;
  repairType: RepairType;
  priority: RepairPriority;
  status: RepairStatus;
  reportedDate: string;
  issueDescription: string;
  diagnosis?: string;
  repairShopName?: string;
  repairShopContact?: string;
  repairShopAddress?: string;
  technicianName?: string;
  estimatedCost?: number;
  actualCost?: number;
  partsReplaced?: string;
  laborHours?: number;
  estimatedCompletion?: string;
  startedDate?: string;
  completedDate?: string;
  warrantyClaimRef?: boolean;
  insuranceClaimId?: string;
  invoiceNumber?: string;
  invoiceUrl?: string;
  qualityRating?: number;
  qualityNotes?: string;
  notes?: string;
  createdAt: string;
}

/**
 * Summary of an instrument repair.
 * @property id - Repair ID
 * @property repairType - Type of repair
 * @property priority - Repair priority
 * @property status - Current status
 * @property issueDescription - Issue description
 * @property estimatedCost - Estimated cost
 * @property actualCost - Actual cost
 * @property reportedDate - Date reported
 * @property completedDate - Date completed
 */
export interface InstrumentRepairSummary {
  id: string;
  repairType: RepairType;
  priority: RepairPriority;
  status: RepairStatus;
  issueDescription: string;
  estimatedCost?: number;
  actualCost?: number;
  reportedDate: string;
  completedDate?: string;
}

/**
 * Full loan record for an instrument.
 * @property id - Loan ID
 * @property borrower - User borrowing the instrument
 * @property loanType - Type of loan
 * @property purpose - Purpose of the loan
 * @property loanDate - Date loaned out
 * @property expectedReturnDate - Expected return date
 * @property actualReturnDate - Actual return date
 * @property conditionAtLoan - Condition when loaned
 * @property conditionAtReturn - Condition when returned
 * @property accessoriesLoaned - Accessories included
 * @property accessoriesReturned - Accessories returned
 * @property depositAmount - Deposit collected
 * @property rentalFee - Rental fee charged
 * @property status - Current loan status
 * @property damageReported - Damage report
 * @property damageCost - Cost of damage
 * @property notes - Additional notes
 * @property createdAt - Record creation timestamp
 */
export interface InstrumentLoan {
  id: string;
  borrower: {
    id: string;
    firstName: string;
    lastName: string;
    email?: string;
  };
  loanType: LoanType;
  purpose?: string;
  loanDate: string;
  expectedReturnDate?: string;
  actualReturnDate?: string;
  conditionAtLoan: AssetCondition;
  conditionAtReturn?: AssetCondition;
  accessoriesLoaned?: string[];
  accessoriesReturned?: string[];
  depositAmount?: number;
  rentalFee?: number;
  status: LoanStatus;
  damageReported?: string;
  damageCost?: number;
  notes?: string;
  createdAt: string;
}

/**
 * Summary of an instrument loan.
 * @property id - Loan ID
 * @property borrower - Borrower details
 * @property loanType - Type of loan
 * @property loanDate - Date loaned
 * @property expectedReturnDate - Expected return
 * @property actualReturnDate - Actual return
 * @property status - Loan status
 */
export interface InstrumentLoanSummary {
  id: string;
  borrower: {
    id: string;
    firstName: string;
    lastName: string;
  };
  loanType: LoanType;
  loanDate: string;
  expectedReturnDate?: string;
  actualReturnDate?: string;
  status: LoanStatus;
}

/**
 * Document attached to an instrument.
 * @property id - Document ID
 * @property documentType - Type of document
 * @property title - Document title
 * @property description - Document description
 * @property fileUrl - URL to access document
 * @property fileName - Original filename
 * @property fileSize - File size in bytes
 * @property mimeType - MIME type
 * @property version - Document version
 * @property validFrom - Validity start date
 * @property validUntil - Validity end date
 * @property isPublic - Whether publicly accessible
 * @property tags - Document tags
 * @property createdAt - Upload timestamp
 */
export interface InstrumentDocument {
  id: string;
  documentType: DocumentType;
  title: string;
  description?: string;
  fileUrl: string;
  fileName: string;
  fileSize?: number;
  mimeType?: string;
  version?: string;
  validFrom?: string;
  validUntil?: string;
  isPublic?: boolean;
  tags?: string[];
  createdAt: string;
}

/**
 * Summary of an instrument document.
 * @property id - Document ID
 * @property documentType - Type of document
 * @property title - Document title
 * @property fileUrl - Access URL
 * @property fileName - Original filename
 * @property createdAt - Upload timestamp
 */
export interface InstrumentDocumentSummary {
  id: string;
  documentType: DocumentType;
  title: string;
  fileUrl: string;
  fileName: string;
  createdAt: string;
}

/**
 * Event in instrument history audit log.
 * @property id - Event ID
 * @property eventType - Type of event
 * @property eventDate - When event occurred
 * @property description - Event description
 * @property oldValue - Previous value (for changes)
 * @property newValue - New value (for changes)
 * @property fieldChanged - Field that changed
 * @property relatedId - ID of related record
 * @property relatedType - Type of related record
 * @property user - User who triggered event
 */
export interface InstrumentHistoryEvent {
  id: string;
  eventType: string;
  eventDate: string;
  description: string;
  oldValue?: string;
  newValue?: string;
  fieldChanged?: string;
  relatedId?: string;
  relatedType?: string;
  user?: {
    id: string;
    firstName: string;
    lastName: string;
  };
}

/**
 * Insurance policy for instruments.
 * @property id - Policy ID
 * @property policyNumber - Policy number
 * @property providerName - Insurance provider name
 * @property providerContact - Provider contact name
 * @property providerPhone - Provider phone
 * @property providerEmail - Provider email
 * @property policyType - Type of policy
 * @property coverageType - Coverage type
 * @property coverageAmount - Maximum coverage
 * @property deductible - Policy deductible
 * @property currency - Currency code
 * @property premiumAmount - Premium amount
 * @property premiumFrequency - Premium payment frequency
 * @property premiumDueDate - Next premium due
 * @property startDate - Policy start date
 * @property endDate - Policy end date
 * @property autoRenew - Auto-renewal status
 * @property status - Policy status
 * @property coveredAssetsCount - Number of assets covered
 * @property totalCoveredValue - Total covered value
 * @property createdAt - Record creation timestamp
 */
export interface InsurancePolicy {
  id: string;
  policyNumber: string;
  providerName: string;
  providerContact?: string;
  providerPhone?: string;
  providerEmail?: string;
  policyType: InsurancePolicyType;
  coverageType: InsuranceCoverageType;
  coverageAmount: number;
  deductible: number;
  currency: string;
  premiumAmount?: number;
  premiumFrequency?: 'monthly' | 'quarterly' | 'yearly';
  premiumDueDate?: string;
  startDate: string;
  endDate?: string;
  autoRenew: boolean;
  status: 'active' | 'expired' | 'cancelled';
  coveredAssetsCount?: number;
  totalCoveredValue?: number;
  createdAt: string;
}

/**
 * Detailed insurance policy with covered assets and claims.
 * @property coverageDetails - Coverage detail text
 * @property exclusions - Policy exclusions
 * @property documentUrl - URL to policy document
 * @property coveredAssets - List of covered instruments
 * @property claims - List of claims on this policy
 */
export interface InsurancePolicyDetail extends InsurancePolicy {
  coverageDetails?: string;
  exclusions?: string;
  documentUrl?: string;
  coveredAssets: {
    id: string;
    asset: {
      id: string;
      name: string;
      instrumentType: string;
      serialNumber?: string;
    };
    coveredAmount: number;
    coverageStart: string;
    coverageEnd?: string;
    specialConditions?: string;
  }[];
  claims: {
    id: string;
    assetName: string;
    claimNumber?: string;
    claimDate: string;
    incidentType: IncidentType;
    claimedAmount?: number;
    approvedAmount?: number;
    paidAmount?: number;
    status: ClaimStatus;
  }[];
}

/**
 * Insurance claim record.
 * @property id - Claim ID
 * @property claimNumber - Insurance claim number
 * @property claimDate - Date claim filed
 * @property incidentDate - Date of incident
 * @property incidentType - Type of incident
 * @property incidentDescription - Description of incident
 * @property incidentLocation - Where incident occurred
 * @property claimedAmount - Amount claimed
 * @property approvedAmount - Amount approved
 * @property paidAmount - Amount paid
 * @property status - Claim status
 * @property resolutionDate - Date resolved
 * @property policy - Related policy details
 * @property asset - Related instrument details
 * @property createdAt - Record creation timestamp
 */
export interface InsuranceClaim {
  id: string;
  claimNumber?: string;
  claimDate: string;
  incidentDate: string;
  incidentType: IncidentType;
  incidentDescription: string;
  incidentLocation?: string;
  claimedAmount?: number;
  approvedAmount?: number;
  paidAmount?: number;
  status: ClaimStatus;
  resolutionDate?: string;
  policy: {
    id: string;
    policyNumber: string;
    providerName: string;
  };
  asset: {
    id: string;
    name: string;
    instrumentType: string;
  };
  createdAt: string;
}

/**
 * Generic paginated result wrapper.
 * @template T - Type of items in the result
 * @property data - Array of result items
 * @property total - Total number of items
 * @property page - Current page number
 * @property limit - Items per page
 * @property totalPages - Total number of pages
 */
export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages?: number;
}
