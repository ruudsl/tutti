// =============================================================================
// SPOND INTEGRATION
// =============================================================================

/**
 * Spond integration configuration status.
 * @property configured - Whether Spond credentials are set up
 * @property username - Spond account username/email
 * @property groupId - Selected Spond group ID
 * @property syncEnabled - Whether automatic sync is enabled
 * @property lastSync - ISO timestamp of last successful sync
 */
export interface SpondConfig {
  configured: boolean;
  username?: string;
  groupId?: string | null;
  syncEnabled?: boolean;
  lastSync?: string | null;
}

/**
 * A group from the Spond platform.
 * @property id - Spond group ID
 * @property name - Display name of the group
 * @property memberCount - Number of members in the group
 */
export interface SpondGroup {
  id: string;
  name: string;
  memberCount: number;
}

/**
 * Result of a Spond synchronization operation.
 * @property message - Human-readable status message
 * @property synced - Number of items successfully synced
 * @property total - Total number of items processed
 */
export interface SpondSyncResult {
  message: string;
  synced: number;
  total: number;
}

/**
 * Mapping between a Harmonie orchestra and a Spond group.
 * @property id - Unique identifier for this mapping
 * @property orchestraId - Harmonie orchestra ID
 * @property orchestraName - Display name of the orchestra
 * @property spondGroupId - Spond group ID
 * @property spondGroupName - Display name of the Spond group
 */
export interface SpondOrchestraGroup {
  id: string;
  orchestraId: string;
  orchestraName: string;
  spondGroupId: string;
  spondGroupName?: string;
}

/**
 * Mapping between a Harmonie user and a Spond member.
 * @property id - Unique identifier for this link
 * @property spondMemberId - Spond member ID
 * @property userId - Harmonie user ID
 * @property spondMemberName - Member name from Spond
 * @property firstName - User's first name
 * @property lastName - User's last name
 * @property email - User's email address
 */
export interface SpondMemberLink {
  id: string;
  spondMemberId: string;
  userId: string;
  spondMemberName?: string;
  firstName: string;
  lastName: string;
  email: string;
}

// =============================================================================
// EXTERNAL SERVICE CONFIGURATIONS
// =============================================================================

/**
 * Microsoft Azure AD/Entra configuration for SSO.
 * @property clientId - Azure application client ID
 * @property tenantId - Azure tenant ID
 * @property enabled - Whether Microsoft SSO is enabled
 * @property configured - Whether all required settings are configured
 * @property redirectUri - OAuth redirect URI
 */
export interface MicrosoftConfig {
  clientId: string;
  tenantId: string;
  enabled: boolean;
  configured: boolean;
  redirectUri: string;
}

/**
 * SMTP email server configuration.
 * @property host - SMTP server hostname
 * @property port - SMTP server port
 * @property secure - Whether to use TLS/SSL
 * @property user - SMTP authentication username
 * @property from - Default sender email address
 * @property enabled - Whether email sending is enabled
 * @property configured - Whether all required settings are configured
 */
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
  enabled: boolean;
  configured: boolean;
}

/**
 * Telegram bot configuration for notifications.
 * @property tokenPreview - Masker zonder tekens van het token; leeg als er geen is
 * @property configured - Whether bot token is set
 * @property enabled - Whether Telegram notifications are enabled
 */
export interface TelegramConfig {
  tokenPreview: string;
  configured: boolean;
  enabled: boolean;
  /** Of Telegram berichten van leden aan de bot doorstuurt. */
  webhookActive?: boolean;
}

/** Een adres dat de ontvangende mailserver voorgoed weigert. */
export interface UndeliverableAddress {
  id: string;
  email: string;
  memberId: string | null;
  memberName: string | null;
  smtpCode: number;
  smtpMessage: string | null;
  attempts: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

/**
 * WhatsApp integration configuration.
 * Supports both Meta Business API and Twilio providers.
 * @property provider - Active WhatsApp provider
 * @property enabled - Whether WhatsApp messaging is enabled
 * @property configured - Whether any provider is fully configured
 * @property meta - Meta Business API configuration
 * @property twilio - Twilio WhatsApp configuration
 */
export interface WhatsAppConfig {
  provider: 'meta' | 'twilio';
  enabled: boolean;
  configured: boolean;
  meta: { phoneNumberId: string; accessTokenPreview: string; configured: boolean };
  twilio: { accountSid: string; authTokenPreview: string; whatsappFrom: string; configured: boolean };
}
