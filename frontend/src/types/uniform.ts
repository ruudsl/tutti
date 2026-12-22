// =============================================================================
// UNIFORMS MANAGEMENT (UNIFORMEN-INVENTARIS)
// =============================================================================

/**
 * Represents a uniform item in inventory.
 * @property id - Unique identifier
 * @property itemType - Type of uniform item (e.g., "Jacket", "Pants", "Tie")
 * @property sizeStandard - Standard size (e.g., "M", "L", "XL")
 * @property sizeLength - Length measurement in cm
 * @property sizeWidth - Width measurement in cm
 * @property color - Color of the item
 * @property condition - Current condition of the item
 * @property status - Availability status
 * @property notes - Additional notes
 * @property purchaseDate - Date item was purchased
 * @property purchasePrice - Original purchase price
 * @property currentUser - Member currently assigned this item
 * @property createdAt - Record creation timestamp
 * @property updatedAt - Record last update timestamp
 */
export interface UniformItem {
  id: string;
  itemType: string;
  sizeStandard: string | null;
  sizeLength: number | null;
  sizeWidth: number | null;
  color: string | null;
  condition: 'good' | 'fair' | 'poor';
  status: 'available' | 'issued' | 'in_repair' | 'written_off';
  notes: string | null;
  purchaseDate: string | null;
  purchasePrice: number | null;
  currentUser: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Record of uniform item assignment to a member.
 * @property id - Unique identifier
 * @property user - User assigned the uniform
 * @property assignedDate - Date item was assigned
 * @property returnedDate - Date item was returned (null if still assigned)
 * @property conditionAtAssignment - Condition when assigned
 * @property conditionAtReturn - Condition when returned
 * @property notes - Additional notes
 */
export interface UniformAssignment {
  id: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  assignedDate: string;
  returnedDate: string | null;
  conditionAtAssignment: string | null;
  conditionAtReturn: string | null;
  notes: string | null;
}

/**
 * Detailed uniform item information including assignment history.
 * @property assignmentHistory - History of all assignments
 */
export interface UniformItemDetail extends UniformItem {
  assignmentHistory: UniformAssignment[];
}

/**
 * Requirement for a specific item type in a uniform set.
 * @property id - Unique identifier
 * @property itemType - Type of uniform item required
 * @property quantity - Number of items required
 */
export interface UniformSetRequirement {
  id: string;
  itemType: string;
  quantity: number;
}

/**
 * A defined set of uniform items (e.g., "Concert Uniform", "Parade Uniform").
 * @property id - Unique identifier
 * @property name - Name of the uniform set
 * @property description - Description of when/how to use this set
 * @property requirements - List of required items for the set
 * @property createdAt - Record creation timestamp
 */
export interface UniformSet {
  id: string;
  name: string;
  description: string | null;
  requirements: UniformSetRequirement[];
  createdAt: string;
}

/**
 * Uniform item type option for dropdowns.
 * @property value - Internal value
 * @property label - Display label
 */
export interface UniformItemType {
  value: string;
  label: string;
}

/**
 * Availability count for a specific uniform size.
 * @property itemType - Type of uniform item
 * @property sizeStandard - Size standard
 * @property count - Number of available items
 */
export interface UniformSizeAvailability {
  itemType: string;
  sizeStandard: string;
  count: number;
}
