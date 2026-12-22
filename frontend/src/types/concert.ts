// =============================================================================
// CONCERTS (CONCERT-ARCHIEF)
// =============================================================================

/**
 * Represents a concert or performance event.
 * @property id - Unique identifier
 * @property name - Name/title of the concert
 * @property date - Start date in YYYY-MM-DD format
 * @property endDate - End date for multi-day events
 * @property location - Venue name and address
 * @property venueType - Type of venue (e.g., "indoor", "outdoor")
 * @property concertType - Type of concert (e.g., "regular", "festival")
 * @property description - Public description
 * @property notes - Internal notes
 * @property programCount - Number of pieces in the program
 * @property attendanceCount - Number of confirmed attendees
 * @property mediaCount - Number of media files attached
 * @property wheelchairSpaces - Number of wheelchair accessible spaces
 * @property companionSpaces - Number of companion spaces
 * @property hearingLoopAvailable - Whether hearing loop is available
 * @property hasAccessibilityInfo - Whether accessibility info is configured
 * @property createdBy - User who created the concert record
 * @property createdAt - Record creation timestamp
 * @property updatedAt - Record last update timestamp
 */
export interface Concert {
  id: string;
  name: string;
  date: string;
  endDate: string | null;
  location: string | null;
  venueType: string | null;
  concertType: string | null;
  description: string | null;
  notes: string | null;
  programCount: number;
  attendanceCount: number;
  mediaCount: number;
  wheelchairSpaces?: number | null;
  companionSpaces?: number | null;
  hearingLoopAvailable?: boolean;
  hasAccessibilityInfo?: boolean;
  createdBy: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A piece in a concert program.
 * @property id - Unique identifier
 * @property musicTitleId - Reference to library music title
 * @property title - Display title
 * @property composer - Composer name
 * @property arranger - Arranger name
 * @property sortOrder - Order in the program
 * @property notes - Performance notes
 * @property partOfSet - Name of medley/set this is part of
 * @property youtubeUrl - Reference recording URL
 * @property durationSeconds - Piece duration in seconds
 */
export interface ConcertProgramItem {
  id: string;
  musicTitleId: string | null;
  title: string;
  composer: string | null;
  arranger: string | null;
  sortOrder: number;
  notes: string | null;
  partOfSet: string | null;
  youtubeUrl?: string | null;
  durationSeconds?: number | null;
}

/**
 * Media file attached to a concert.
 * @property id - Unique identifier
 * @property mediaType - Type of media (e.g., "photo", "video", "audio")
 * @property url - External URL (for linked media)
 * @property filePath - Server path (for uploaded media)
 * @property description - Description or caption
 * @property uploadedBy - User who uploaded the media
 * @property createdAt - Upload timestamp
 */
export interface ConcertMedia {
  id: string;
  mediaType: string;
  url: string | null;
  filePath: string | null;
  description: string | null;
  uploadedBy: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
  createdAt: string;
}

/**
 * Attendance record for a concert.
 * @property id - Unique identifier
 * @property user - Linked user (if registered member)
 * @property memberName - Display name of the performer
 * @property instrumentPlayed - Instrument played at this concert
 * @property notes - Additional notes
 */
export interface ConcertAttendance {
  id: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  memberName: string;
  instrumentPlayed: string | null;
  notes: string | null;
}

/**
 * Detailed concert information including program, media, and attendance.
 * Extends Concert with full nested data and accessibility details.
 * @property program - Ordered list of program items
 * @property media - Attached media files
 * @property attendance - Performer attendance list
 * @property accessibleParkingInfo - Accessible parking information
 * @property accessibilityInfo - General accessibility information
 * @property accessibilityContactEmail - Email for accessibility inquiries
 * @property accessibilityContactPhone - Phone for accessibility inquiries
 */
export interface ConcertDetail extends Omit<
  Concert,
  'programCount' | 'attendanceCount' | 'mediaCount' | 'hasAccessibilityInfo'
> {
  program: ConcertProgramItem[];
  media: ConcertMedia[];
  attendance: ConcertAttendance[];
  accessibleParkingInfo?: string | null;
  accessibilityInfo?: string | null;
  accessibilityContactEmail?: string | null;
  accessibilityContactPhone?: string | null;
}

/**
 * Statistical data about concerts.
 * @property totalConcerts - Total number of concerts
 * @property concertsPerYear - Concert count by year
 * @property mostPlayedPieces - Most frequently performed pieces
 * @property concertsPerType - Concert count by type
 */
export interface ConcertStatistics {
  totalConcerts: number;
  concertsPerYear: { year: string; count: number }[];
  mostPlayedPieces: { title: string; playCount: number; lastPlayed: string }[];
  concertsPerType: { type: string; count: number }[];
}

/**
 * Performance history for a specific piece.
 * @property title - Piece title
 * @property playCount - Number of times performed
 * @property lastPlayed - Date of most recent performance
 * @property history - List of all performances
 */
export interface PieceHistory {
  title: string;
  playCount: number;
  lastPlayed: string | null;
  history: {
    concertId: string;
    concertName: string;
    date: string;
    location: string | null;
    notes: string | null;
  }[];
}

/**
 * Concert type option for dropdowns.
 * @property value - Internal value
 * @property label - Display label
 */
export interface ConcertType {
  value: string;
  label: string;
}

/**
 * Venue type option for dropdowns.
 * @property value - Internal value
 * @property label - Display label
 */
export interface VenueType {
  value: string;
  label: string;
}

/**
 * Media type option for dropdowns.
 * @property value - Internal value
 * @property label - Display label
 */
export interface MediaType {
  value: string;
  label: string;
}
