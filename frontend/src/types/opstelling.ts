// =============================================================================
// SEATING ARRANGEMENTS (ORKEST OPSTELLING)
// =============================================================================

/**
 * An instrument assigned to a seating section.
 * @property id - Instrument ID
 * @property name - Instrument name
 * @property tuning - Instrument tuning
 * @property sortOrder - Order within the section
 */
export interface SeatingSectionInstrument {
  id: string;
  name: string;
  tuning: string | null;
  sortOrder: number;
}

/**
 * A section in the orchestra seating arrangement.
 * @property id - Unique identifier
 * @property name - Section name (e.g., "Clarinets", "Trumpets")
 * @property rowNumber - Row in the seating chart
 * @property sortOrder - Order within the row
 * @property instruments - Instruments in this section
 * @property createdAt - Record creation timestamp
 */
export interface SeatingSection {
  id: string;
  name: string;
  rowNumber: number;
  sortOrder: number;
  instruments: SeatingSectionInstrument[];
  createdAt: string;
}

/**
 * Assignment of a member to a seat.
 * @property id - Unique identifier
 * @property userId - Assigned user ID
 * @property userName - User's display name
 * @property userEmail - User's email
 * @property sectionId - Section ID
 * @property sectionName - Section name
 * @property rowNumber - Row number
 * @property positionInSection - Position within the section
 * @property seatLabel - Optional seat label
 * @property notes - Additional notes
 * @property instruments - Instruments the user plays
 */
export interface SeatingAssignment {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  sectionId: string;
  sectionName: string;
  rowNumber: number;
  positionInSection: number;
  seatLabel: string | null;
  notes: string | null;
  instruments: string | null;
}

/**
 * Seating neighbor preference for a member.
 * @property id - Unique identifier
 * @property userId - User ID who set the preference
 * @property userName - User's display name
 * @property neighborUserId - Neighbor user ID
 * @property neighborUserName - Neighbor's display name
 * @property preference - Whether to prefer or avoid sitting next to this person
 */
export interface SeatingNeighbor {
  id: string;
  userId: string;
  userName: string;
  neighborUserId: string;
  neighborUserName: string;
  preference: 'preferred' | 'avoid';
}

/**
 * Seat assignment for a specific rehearsal.
 * @property id - Unique identifier
 * @property userId - User ID (if linked)
 * @property spondMemberId - Spond member ID (if from Spond)
 * @property memberName - Member display name
 * @property instrumentName - Instrument being played
 * @property sectionId - Section ID
 * @property sectionName - Section name
 * @property rowNumber - Row number in seating
 * @property positionInRow - Position within row
 * @property isConductor - Whether this is the conductor position
 */
export interface RehearsalSeat {
  id: string;
  userId: string | null;
  spondMemberId: string | null;
  memberName: string;
  instrumentName: string | null;
  sectionId: string | null;
  sectionName: string | null;
  rowNumber: number;
  positionInRow: number;
  isConductor?: boolean;
}

/**
 * Section summary for seating chart display.
 * @property id - Section ID
 * @property name - Section name
 * @property rowNumber - Row number
 * @property seatCount - Number of seats in section
 */
export interface SeatingChartSection {
  id: string;
  name: string;
  rowNumber: number;
  seatCount: number;
}

/**
 * Individual seat in the seating chart.
 * @property id - Seat ID
 * @property userId - Assigned user ID
 * @property memberName - Member's display name
 * @property instrumentName - Instrument name
 * @property rowNumber - Row number
 * @property positionInRow - Position within row
 * @property sectionName - Section name
 * @property isConductor - Whether this is conductor position
 */
export interface SeatingChartSeat {
  id: string;
  userId: string | null;
  memberName: string;
  instrumentName: string | null;
  rowNumber: number;
  positionInRow: number;
  sectionName: string | null;
  isConductor?: boolean;
}

/**
 * Complete seating chart for an orchestra.
 * @property orchestraId - Orchestra ID
 * @property orchestraName - Orchestra name
 * @property sections - List of sections
 * @property seats - List of all seats
 * @property totalRows - Total number of rows
 */
export interface SeatingChart {
  orchestraId: string;
  orchestraName: string;
  sections: SeatingChartSection[];
  seats: SeatingChartSeat[];
  totalRows: number;
}
