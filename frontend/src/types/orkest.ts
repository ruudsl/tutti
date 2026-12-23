// =============================================================================
// INSTRUMENTS & ORCHESTRAS
// =============================================================================

/**
 * Represents a musical instrument type.
 * @property id - Unique identifier
 * @property name - Display name of the instrument (e.g., "Clarinet", "Trumpet")
 * @property tuning - Transposition key (e.g., "Bb", "Eb"), null for concert pitch
 * @property clef - Musical clef used (e.g., "treble", "bass")
 * @property aliases - Alternative names for the instrument
 */
export interface Instrument {
  id: string;
  name: string;
  tuning: string | null;
  clef?: string | null;
  aliases?: { id: string; name: string }[];
  /** Uit de standaardlijst voor alle verenigingen (anders een eigen instrument). */
  standaard?: boolean;
  /** Een standaardinstrument dat deze vereniging heeft verborgen. */
  verborgen?: boolean;
}

/**
 * Represents an orchestra or ensemble within an association.
 * @property id - Unique identifier
 * @property name - Display name of the orchestra
 * @property memberCount - Number of active members
 * @property listCount - Number of music lists associated with this orchestra
 */
export interface Orchestra {
  id: string;
  name: string;
  memberCount?: number;
  listCount?: number;
}
