// =============================================================================
// ASSOCIATION SETTINGS
// =============================================================================

/**
 * Represents a music association (parent organization).
 * @property id - Unique identifier
 * @property name - Legal/official name of the association
 * @property memberCount - Total number of registered members
 * @property orchestraCount - Number of orchestras/ensembles
 */
export interface Association {
  id: string;
  name: string;
  memberCount?: number;
  orchestraCount?: number;
}

/**
 * Configuration settings for an association's branding and appearance.
 * @property name - Internal name/identifier
 * @property displayName - Public display name
 * @property logoPath - Server path to logo file
 * @property logoUrl - Public URL to access logo
 * @property theme - Custom theme color settings
 */
export interface AssociationSettings {
  name: string;
  displayName: string;
  logoPath: string | null;
  logoUrl: string | null;
  theme: ThemeSettings | null;
}

/**
 * Custom theme color and typography settings.
 * All color values are CSS color strings (hex, rgb, etc.).
 * @property primaryColor - Main brand color
 * @property primaryDarkColor - Darker variant of primary color
 * @property secondaryColor - Secondary accent color
 * @property successColor - Color for success states
 * @property dangerColor - Color for errors and destructive actions
 * @property warningColor - Color for warnings
 * @property backgroundColor - Page background color
 * @property surfaceColor - Card/surface background color
 * @property textColor - Primary text color
 * @property textLightColor - Secondary/muted text color
 * @property borderColor - Border color
 * @property fontFamily - CSS font-family string
 * @property fontSizeBase - Base font size in pixels
 * @property borderRadius - Border radius in pixels
 */
export interface ThemeSettings {
  primaryColor?: string;
  primaryDarkColor?: string;
  secondaryColor?: string;
  successColor?: string;
  dangerColor?: string;
  warningColor?: string;
  backgroundColor?: string;
  surfaceColor?: string;
  textColor?: string;
  textLightColor?: string;
  borderColor?: string;
  fontFamily?: string;
  fontSizeBase?: number;
  borderRadius?: number;
}
