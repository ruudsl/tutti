import type { Instrument, Orchestra } from './orkest';

// =============================================================================
// AUTHENTICATION & USER MANAGEMENT
// =============================================================================

/**
 * Represents a user in the system with their profile and role information.
 * @property id - Unique identifier for the user
 * @property email - User's email address used for login
 * @property firstName - User's first name
 * @property lastName - User's last name
 * @property role - User's permission role in the association
 * @property associationId - ID of the association the user belongs to, null for system admins
 * @property associationName - Display name of the user's association
 * @property mfaEnabled - Whether multi-factor authentication is enabled
 * @property mustChangePassword - Het lid heeft nog het tijdelijke wachtwoord van de aanmelding en moet eerst een eigen kiezen
 * @property tweestapInstellenVerplicht - De vereniging verplicht tweestapsverificatie en het lid heeft die nog niet
 * @property lastLogin - ISO timestamp of last successful login
 * @property photoUrl - URL to the user's profile photo
 * @property instruments - List of instruments the user plays
 * @property orchestras - List of orchestras the user is a member of
 */
export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'admin' | 'board' | 'music_committee' | 'equipment_committee' | 'uniforms_committee' | 'conductor' | 'member';
  associationId: string | null;
  associationName?: string;
  mfaEnabled?: boolean;
  mustChangePassword?: boolean;
  tweestapInstellenVerplicht?: boolean;
  /** De bewaarde taalkeuze; null als het lid er nog geen koos. */
  taal?: string | null;
  lastLogin?: string | null;
  photoUrl?: string | null;
  instruments?: Instrument[];
  orchestras?: Orchestra[];
}

/**
 * Response returned when setting up multi-factor authentication.
 * @property secret - The MFA secret key for manual entry
 * @property qrCode - Base64-encoded QR code image for scanning
 * @property message - Human-readable status message
 */
export interface MfaSetupResponse {
  secret: string;
  qrCode: string;
  message: string;
}

/**
 * Response returned from login attempt.
 * @property token - JWT authentication token, present on successful login
 * @property user - User profile data, present on successful login
 * @property requiresMfa - True if MFA verification is required to complete login
 * @property message - Status or error message
 */
export interface LoginResponse {
  token?: string;
  user?: User;
  requiresMfa?: boolean;
  message?: string;
}

/**
 * Standard authentication response containing token and user data.
 * @property token - JWT authentication token
 * @property user - Authenticated user's profile
 */
export interface AuthResponse {
  token: string;
  user: User;
}
