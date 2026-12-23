// =============================================================================
// MUSIC LIBRARY
// =============================================================================

/**
 * Represents a music list (setlist or repertoire collection).
 * @property id - Unique identifier
 * @property name - Display name of the list
 * @property orchestraId - ID of the orchestra this list belongs to
 * @property orchestraName - Display name of the associated orchestra
 * @property position - Sort order position among lists
 * @property pieceCount - Number of individual parts/pieces on the list
 * @property titleCount - Number of unique titles on the list
 * @property isActive - Whether this is the currently active repertoire
 * @property totalDuration - Combined duration of all pieces in seconds
 * @property listType - Type of list: regular rehearsal or concert program
 * @property concertDate - Date of the concert (for concert lists)
 * @property concertLocation - Venue location (for concert lists)
 */
export interface MusicList {
  id: string;
  name: string;
  orchestraId: string;
  orchestraName?: string;
  position?: number;
  pieceCount?: number;
  titleCount?: number;
  isActive?: boolean;
  totalDuration?: number;
  listType?: 'regular' | 'concert';
  concertDate?: string | null;
  concertLocation?: string | null;
}

/**
 * Represents a music genre/category.
 * @property id - Unique identifier
 * @property name - Display name of the genre
 */
export interface Genre {
  id: string;
  name: string;
  /** Uit de standaardlijst voor alle verenigingen (anders een eigen genre). */
  standaard?: boolean;
  /** Een standaardgenre dat deze vereniging heeft verborgen. */
  verborgen?: boolean;
}

/**
 * Collection of streaming service URLs for a music title.
 * @property spotify_url - Full URL to Spotify track/album
 * @property apple_music_url - Full URL to Apple Music track/album
 * @property youtube_music_url - Full URL to YouTube Music
 * @property spotify_preview_url - URL to 30-second Spotify preview
 * @property apple_music_preview_url - URL to Apple Music preview
 */
export interface StreamingLinks {
  spotify_url?: string | null;
  apple_music_url?: string | null;
  youtube_music_url?: string | null;
  spotify_preview_url?: string | null;
  apple_music_preview_url?: string | null;
}

/**
 * Represents a music title in the library (a composition/arrangement).
 * @property id - Unique identifier
 * @property title - Display title of the piece
 * @property arranger - Name of the arranger
 * @property pieceCount - Number of individual parts uploaded
 * @property youtubeUrl - URL to YouTube reference recording
 * @property description - Detailed description or notes
 * @property durationSeconds - Playing time in seconds
 * @property grade - Difficulty grade/level
 * @property mp3FilePath - Path to uploaded MP3 reference recording
 * @property isShared - Whether this title is shared with other associations
 * @property internalNotes - Private notes visible only to committee
 * @property streamingLinks - Links to streaming service recordings
 * @property instruments - List of instrument names with parts available
 * @property genres - Associated music genres
 * @property onList - Whether this title is on any active list
 * @property lists - Lists this title appears on
 */
export interface MusicTitle {
  id?: string;
  title: string;
  arranger: string | null;
  pieceCount: number;
  youtubeUrl: string | null;
  description: string | null;
  durationSeconds: number;
  grade?: string | null;
  mp3FilePath?: string | null;
  isShared?: boolean;
  internalNotes?: string | null;
  streamingLinks?: StreamingLinks | null;
  instruments: string[];
  genres?: Genre[];
  onList?: boolean;
  lists?: { id: string; name: string; orchestra_name: string }[];
}

/**
 * Represents an individual music piece (a specific part for an instrument).
 * @property id - Unique identifier
 * @property title - Title of the parent composition
 * @property arranger - Name of the arranger
 * @property tuning - Transposition key of this part
 * @property groupNumber - Part number within section (e.g., "1" for 1st clarinet)
 * @property clef - Musical clef used in this part
 * @property youtubeUrl - URL to reference recording
 * @property originalFilename - Original uploaded filename
 * @property instrumentId - ID of the instrument this part is for
 * @property instrumentName - Display name of the instrument
 * @property listName - Name of the list this piece is on
 * @property orchestraName - Name of the orchestra
 */
export interface MusicPiece {
  id: string;
  title: string;
  arranger: string | null;
  tuning: string | null;
  groupNumber: string | null;
  clef: string | null;
  youtubeUrl: string | null;
  originalFilename: string;
  instrumentId: string | null;
  instrumentName: string | null;
  listName?: string;
  orchestraName?: string;
}
