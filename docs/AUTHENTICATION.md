# Authentication

This document describes the authentication flows and security features implemented in the Harmonie Muziek application.

## Overview

The application supports multiple authentication methods:

- Email/password login with optional MFA
- Microsoft Entra ID (Azure AD) SSO
- Social login (Google, Facebook) for guest checkout
- Password reset via email

## JWT Authentication

### Token Structure

Authentication uses JSON Web Tokens (JWT) with the following payload:

```typescript
interface UserPayload {
  id: string; // User UUID
  email: string; // User email
  role: string; // User role (admin, member, etc.)
  associationId: string | null; // Tenant/association ID
}
```

### Token Generation

```typescript
// backend/src/middleware/auth.ts
export function generateToken(user: {
  id: string;
  email: string;
  role: string;
  association_id: string | null;
}): string {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      associationId: user.association_id,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }, // Default: 7 days
  );
}
```

### Token Validation

`authenticateToken` in `backend/src/middleware/auth.ts` guards every protected route. It does more than check the signature. On each request it also looks up:

- the session in `user_sessions` (only a hash of the token is stored); a revoked session gets a 401;
- the member and the association: a deleted or inactive member, or a closed association, gets a 401;
- whether the member must first do something else; that gives a 403 with a fixed `code`:
  - `WACHTWOORD_WIJZIGEN_VERPLICHT`: choose an own password first (someone else set the current one);
  - `TWEESTAP_INSTELLEN_VERPLICHT`: set up two-step verification first (see below).

If the database cannot be read, the request is refused with a 503. The WebSocket connection applies the same rules.

A session token only counts in the `Authorization` header. In the URL (`?token=`) it is refused.

### Download Tokens

An `<img>`, `<audio>` or a new browser window cannot send a header. For those there are short-lived tokens, valid for 5 minutes and only for reading:

```
POST /api/download-token                                   # general download token
POST /api/download-token/bron  { "soort": "mp3", "id": "<filename>" }   # one source only
```

The response contains `token` and `expiresIn`; append the token to the URL as `?token=`. A token for one source stops working when the session it was requested with ends.

### Optional Authentication

`optionalAuth` is for routes that work with or without authentication. Without a valid token the request continues without a user.

## Login Flow

### Standard Login

```
POST /api/auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "password123"
}
```

**Response (success):**

```json
{
  "token": "<jwt>",
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "firstName": "John",
    "lastName": "Doe",
    "role": "member",
    "associationId": "association-uuid",
    "associationName": "Harmonie Example",
    "mfaEnabled": false,
    "mustChangePassword": false,
    "tweestapInstellenVerplicht": false,
    "taal": "nl"
  }
}
```

A wrong password and an unknown address give the same 401. After a correct password, an inactive member or a closed association gives a 403.

### Login with MFA

If MFA is enabled, the initial login returns:

```json
{
  "requiresMfa": true,
  "message": "MFA verificatie vereist."
}
```

Then submit with MFA code:

```
POST /api/auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "password123",
  "mfaCode": "123456"
}
```

Instead of the code from the app, `mfaCode` can also be a recovery code. Each recovery code works once.

### Logout

```
POST /api/auth/logout
Authorization: Bearer <token>
```

This revokes the session on the server, so the token no longer works.

### Rate Limiting

Login attempts are limited in two ways. Both return 429 Too Many Requests:

- **5 failed attempts per 15 minutes per IP address.** `AUTH_RATE_LIMIT_MAX_REQUESTS` (default 10) sets a second limit on the same route, so only a value below 5 has an effect.
- **An increasing wait per e-mail address and IP address**: after 5 failures 1 minute, then 2, 4 and so on, up to 15 minutes. The response has a `Retry-After` header. Wrong MFA codes also count per account.

There is no account lock: attempts from one address do not keep the member out elsewhere. See `backend/src/utils/inlogvertraging.ts`.

## Multi-Factor Authentication (MFA)

### Setup Flow

1. **Generate MFA Secret**

```
POST /api/auth/mfa/setup
Authorization: Bearer <token>
```

Response:

```json
{
  "secret": "<base32-secret>",
  "qrCode": "data:image/png;base64,...",
  "message": "Scan de QR code met je authenticator app en verifieer met een code."
}
```

2. **Verify and Enable MFA**

```
POST /api/auth/mfa/enable
Authorization: Bearer <token>
Content-Type: application/json

{
  "code": "123456"
}
```

The response contains `recoveryCodes`. They are shown only once.

### New Recovery Codes

Replaces all existing recovery codes. Requires a code from the app:

```
POST /api/auth/mfa/recovery-codes/regenerate
Authorization: Bearer <token>
Content-Type: application/json

{
  "code": "123456"
}
```

### Disable MFA

Requires password confirmation:

```
POST /api/auth/mfa/disable
Authorization: Bearer <token>
Content-Type: application/json

{
  "password": "currentpassword",
  "code": "123456"  // Optional extra verification
}
```

### MFA Status

```
GET /api/auth/mfa/status
Authorization: Bearer <token>
```

### Tweestapsverificatie verplicht per vereniging

Een beheerder kan tweestapsverificatie verplicht stellen
(`associations.tweestap_verplicht`, zie `backend/src/services/tweestapVerplicht.ts`):

| Stand      | Wie moet                  |
| ---------- | ------------------------- |
| `uit`      | niemand (standaard)       |
| `beheer`   | rollen `admin` en `board` |
| `iedereen` | elk lid                   |

```
GET /api/settings/tweestap          -> { "stand": "uit", "zelfAan": true }
PUT /api/settings/tweestap          { "stand": "beheer" }
```

Beide alleen voor de beheerder. Aanzetten (`beheer` of `iedereen`) geeft 400
als de beheerder het zelf nog niet heeft.

Wie moet en het nog niet heeft:

- krijgt bij het inloggen en van `GET /auth/me` het veld
  `tweestapInstellenVerplicht: true`;
- krijgt van elke andere route een 403 met `code: "TWEESTAP_INSTELLEN_VERPLICHT"`,
  behalve `GET /auth/me`, `POST /auth/logout`, `POST /auth/change-password`,
  `POST /auth/mfa/setup`, `POST /auth/mfa/enable` en `GET /auth/mfa/status`;
- krijgt geen websocketverbinding.

Moet het lid ook nog een eigen wachtwoord kiezen
(`WACHTWOORD_WIJZIGEN_VERPLICHT`), dan gaat dat voor. Zolang de vereniging het
verplicht, geeft `POST /auth/mfa/disable` een 403. De rol is die uit het token,
dus de rol in de vereniging waar het verzoek over gaat.

Inloggen via Microsoft vraagt in Tutti geen tweede factor (die zit bij
Microsoft); de plicht geldt ook voor wie zo inlogt, omdat hetzelfde account
meestal ook met een wachtwoord kan inloggen.

## Microsoft Entra ID (SSO)

### Configuration

Microsoft SSO is configured per association in the database:

```typescript
interface MicrosoftConfig {
  microsoft_client_id: string;
  microsoft_client_secret: string; // stored encrypted
  microsoft_tenant_id: string;
  microsoft_enabled: boolean;
}
```

### SSO Flow

1. **Check Availability**

```
GET /api/auth/microsoft/enabled
```

2. **Initiate Login**

```
GET /api/auth/microsoft/login
```

Returns:

```json
{
  "authUrl": "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize?..."
}
```

3. **Handle Callback**

```
POST /api/auth/microsoft/callback
Content-Type: application/json

{
  "code": "authorization-code",
  "state": "csrf-state-token"
}
```

### User Matching

The SSO flow matches Microsoft accounts to existing users:

1. First tries to match by `microsoft_id` (previously linked accounts)
2. Falls back to matching by email address
3. Links Microsoft account to existing user on first successful login
4. Returns error if no matching user found (no auto-provisioning)

### Admin Configuration

```
GET /api/auth/microsoft/config    # Get current config (admin only)
PUT /api/auth/microsoft/config    # Save config (admin only)
DELETE /api/auth/microsoft/config # Remove config (admin only)
```

## Social Login (Guest Checkout)

Social login is used for guest ticket purchases, not full account login.

> The server side works as described here, but the frontend has no page on the
> callback address, so the login is not completed in the app. See
> [INTEGRATIONS.md](INTEGRATIONS.md#google-oauth).

### Google OAuth

1. **Check Availability**

```
GET /api/auth/social/google/enabled
```

2. **Get Auth URL**

```
GET /api/auth/social/google?returnUrl=/tickets/concert-123
```

3. **Handle Callback**

```
GET /api/auth/social/google/callback?code=...&state=...
```

Returns guest checkout token:

```json
{
  "token": "<jwt>",
  "user": {
    "email": "user@gmail.com",
    "name": "John Doe",
    "firstName": "John",
    "lastName": "Doe",
    "authProvider": "google"
  },
  "returnUrl": "/tickets/concert-123"
}
```

### Facebook OAuth

Similar flow to Google:

```
GET /api/auth/social/facebook/enabled
GET /api/auth/social/facebook?returnUrl=/tickets/concert-123
GET /api/auth/social/facebook/callback?code=...&state=...
```

### Guest Checkout Token

Guest tokens are short-lived (30 minutes) and only valid for ticket purchases:

```typescript
interface GuestCheckoutToken {
  type: 'guest_checkout';
  email: string;
  name: string;
  firstName?: string;
  lastName?: string;
  authProvider: 'google' | 'facebook';
  exp: number;
}
```

## Password Reset

### Request Reset

```
POST /api/auth/forgot-password
Content-Type: application/json

{
  "email": "user@example.com"
}
```

**Security features:**

- Rate limited: 3 requests per hour per email
- Returns success even for non-existent emails (prevents enumeration)
- Invalidates any existing reset tokens for the user
- Token expires after 1 hour; only a hash is stored
- The e-mail is sent through the background queue, so the response time does not reveal whether the address exists

After a reset all sessions of the user are revoked.

### Validate Token

```
GET /api/auth/reset-password/validate?token=<token>
```

### Reset Password

```
POST /api/auth/reset-password
Content-Type: application/json

{
  "token": "<reset-token>",
  "newPassword": "newpassword123"
}
```

## Changing the Password

```
POST /api/auth/change-password
Authorization: Bearer <token>
Content-Type: application/json

{
  "currentPassword": "<current>",
  "newPassword": "<new>"
}
```

All other sessions of the user are revoked; the current one stays.

## Session Management

### Active Sessions

Users can view and manage their active sessions:

```
GET /api/sessions
Authorization: Bearer <token>
```

Response:

```json
[
  {
    "id": "session-uuid",
    "ipAddress": "192.168.1.1",
    "userAgent": "Mozilla/5.0...",
    "lastActive": "2024-01-15T10:30:00Z",
    "createdAt": "2024-01-01T08:00:00Z",
    "expiresAt": "2024-01-22T08:00:00Z",
    "isCurrent": true
  }
]
```

### Revoke Session

```
DELETE /api/sessions/:id
Authorization: Bearer <token>
```

### Revoke All Other Sessions

```
DELETE /api/sessions/all
Authorization: Bearer <token>
```

Revokes all sessions except the current one.

## Role-Based Access Control

### Available Roles

- **admin** - Full access within the association
- **board** - Events, tours and invitations
- **music_committee** - Music library, concerts and communication
- **equipment_committee** - Instruments and equipment
- **uniforms_committee** - Uniforms
- **conductor** - Rehearsals and seating
- **member** - Basic member access

Super admins manage the whole installation. That is not a role but a row in the table `super_admins`. See [ROLE_PERMISSIONS.md](ROLE_PERMISSIONS.md) for what each role can do.

A user can be a member of several associations with a different role in each. The role in the token belongs to the association in the token. When an administrator changes a role, the sessions of that user are revoked.

### Role Hierarchy

```typescript
const roleHierarchy: Record<string, number> = {
  admin: 5,
  music_committee: 4,
  conductor: 3,
  section_leader: 2,
  member: 1,
};
```

Only `requireMinRole` uses this. Other roles count as 0, so prefer `requireRole` with the roles by name. `section_leader` cannot be assigned in the application.

### Role Middleware

```typescript
// Require specific role
router.get('/admin-only', authenticateToken, requireRole('admin'), handler);

// Super admins only
router.get('/installation', authenticateToken, requireSuperAdmin, handler);

// Require minimum role level
router.get('/conductor-plus', authenticateToken, requireMinRole('conductor'), handler);

// Section leader with instrument check
router.put(
  '/sections/:id',
  authenticateToken,
  requireSectionLeader((req) => req.params.instrumentId),
  handler,
);
```

## Frontend Integration

### Storing Token

`AuthContext` stores the token and the user in `localStorage`. The API layer in `frontend/src/api/client.ts` adds the `Authorization` header to every request, so call the API through `frontend/src/api/` and not with a bare `fetch`. After a 401 the client removes the token and goes to the login page; after a 403 with one of the codes above it goes to the profile page.

### Auth Context

```typescript
// frontend/src/context/AuthContext.tsx
interface AuthContextType {
  user: User | null; // null when nobody is logged in
  login: (email: string, password: string, mfaCode?: string) => Promise<LoginResponse>;
  loginWithToken: (token: string, user: User) => void;
  logout: () => void;
  refreshProfile: () => Promise<void>;
}

// Usage
const { user, login, logout } = useAuth();
```

### Protected Routes

`PrivateRoute` in `frontend/src/App.tsx` sends visitors without a user to `/login`, members who still have to choose a password or set up two-step verification to `/profile`, and members without the right role to the home page. It also hides pages of a module that is off.

```tsx
<PrivateRoute roles={[ROLES.ADMIN]}>
  <Users />
</PrivateRoute>
```

## Security Considerations

### Token Storage

- JWT tokens are stored in `localStorage`
- Consider `httpOnly` cookies for enhanced security in future versions

### CSRF Protection

- State parameter used in OAuth flows
- The API expects the token in the `Authorization` header, which a browser never adds by itself
- CSRF middleware available for requests without that header (can be enabled via `CSRF_ENABLED` env var)

### Password Requirements

- Minimum 8 characters
- Validated on both client and server

### Rate Limiting

- Login: 5 failed attempts per 15 minutes per IP, plus an increasing wait per address
- Password reset: 3 requests per hour per email

### Audit Logging

- Login events are logged with IP and user agent
- Password changes logged
- MFA enable/disable logged
- Session revocations logged

### Token Expiry

- Default JWT expiry: 7 days (configurable via `JWT_EXPIRES_IN`)
- Password reset tokens: 1 hour
- Guest checkout tokens: 30 minutes
- OAuth state tokens: 10 minutes
