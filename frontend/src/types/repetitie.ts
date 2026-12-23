// =============================================================================
// REHEARSALS
// =============================================================================

/**
 * Default rehearsal schedule configuration.
 * @property id - Unique identifier
 * @property day_of_week - Day of week (0=Sunday, 6=Saturday)
 * @property start_time - Start time in HH:MM format
 * @property end_time - End time in HH:MM format
 * @property location - Default rehearsal venue
 * @property orchestra_id - Associated orchestra ID
 * @property orchestra_name - Display name of the orchestra
 */
export interface RehearsalDefaultDay {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  location: string | null;
  orchestra_id: string | null;
  orchestra_name: string | null;
}

/**
 * Represents a scheduled rehearsal.
 * @property id - Unique identifier
 * @property date - Date in YYYY-MM-DD format
 * @property start_time - Start time in HH:MM format
 * @property end_time - End time in HH:MM format
 * @property location - Rehearsal venue
 * @property type - Rehearsal type: regular, extra, or cancelled
 * @property notes - Additional notes or agenda
 * @property orchestra_id - Associated orchestra ID
 * @property orchestra_name - Display name of the orchestra
 * @property spond_event_id - Linked Spond event ID for attendance sync
 * @property created_by - User ID of creator
 * @property created_by_name - Display name of creator
 * @property piece_count - Number of pieces on the agenda
 * @property accepted_count - Number of members who accepted attendance
 * @property declined_count - Number of members who declined attendance
 */
export interface Rehearsal {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  location: string | null;
  type: 'regular' | 'extra' | 'cancelled';
  notes: string | null;
  orchestra_id: string | null;
  orchestra_name: string | null;
  spond_event_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  piece_count: number;
  accepted_count: number;
  declined_count: number;
  /** Actieve leden van het orkest die nog niets lieten weten. */
  no_response_count?: number;
  /** De eigen aan- of afmelding van wie de lijst opvraagt; null als die nog niet gereageerd heeft. */
  my_status?: 'accepted' | 'declined' | null;
}

/**
 * A music piece scheduled for a rehearsal.
 * @property id - Music title ID
 * @property title - Display title
 * @property notes - Rehearsal-specific notes
 * @property sort_order - Order in the rehearsal agenda
 */
export interface RehearsalPiece {
  id: string;
  title: string;
  notes: string | null;
  sort_order: number;
}

/**
 * Attendance record for a rehearsal.
 * @property id - Unique identifier
 * @property user_id - Linked user ID (if member has account)
 * @property spond_member_id - Linked Spond member ID
 * @property member_name - Display name of the member
 * @property status - Attendance response status
 */
export interface RehearsalAttendance {
  id: string;
  user_id: string | null;
  spond_member_id: string | null;
  member_name: string;
  status: 'accepted' | 'declined' | 'waiting' | 'unknown';
}

/**
 * Detailed rehearsal information including pieces and attendance.
 * Extends Rehearsal with nested collections.
 * @property pieces - List of pieces on the rehearsal agenda
 * @property attendance - List of attendance records
 */
export interface RehearsalDetail extends Rehearsal {
  pieces: RehearsalPiece[];
  attendance: RehearsalAttendance[];
}
