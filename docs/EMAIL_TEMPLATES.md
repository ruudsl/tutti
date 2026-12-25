# Email Templates

This document describes the email templates used in Tutti for transactional emails.

## Overview

Tutti uses TypeScript-based email templates that generate both plain text and HTML versions of emails. Templates support multiple languages (Dutch, English, German).

## Template Location

Email templates are located in:

```
/backend/src/templates/emails/
```

## Structure

Each template exists in three language variants:

```
{template-name}.nl.ts
{template-name}.en.ts
{template-name}.de.ts
```

Every variant exports a `get{Name}EmailContent(data)` function that returns `{ subject, text, html }`. Shared data interfaces live in `/backend/src/templates/emails/types.ts`.

### Language selector helper

`/backend/src/templates/emails/index.ts` is the central entry point. It exports:

- `resolveEmailLanguage(language?: string | null): EmailLanguage` — normalizes any value to `'nl' | 'en' | 'de'`, defaulting to `'nl'`.
- One selector per template that picks the right language variant and renders it, e.g.:

```typescript
import { getWelcomeEmail } from '../templates/emails';

const { subject, text, html } = getWelcomeEmail(
  { userName, associationName, loginUrl },
  taalVan(userId), // optional; defaults to 'nl'
);
await sendEmail({ to, subject, text, html });
```

Available selectors: `getPasswordResetEmail`, `getWelcomeEmail`, `getRehearsalReminderEmail`, `getConcertReminderEmail`, `getAvailabilityRequestEmail`, `getPollNotificationEmail`, `getTaskAssignmentEmail`, `getAccountVerificationEmail`, `getUitnodigingEmail`.

The language of a member is stored in `users.taal`; the app keeps it up to date when the member switches language (`PUT /auth/taal`). `taalVan(userId)` in `/backend/src/services/taal.ts` returns it. For someone without an account, such as an invited or new member, the language of the sender is used.

### Escaping

Names and titles come from users. The selectors render through `renderVeilig` (`htmlVeilig.ts`), which escapes every value in the HTML version and leaves the subject and the plain text as they are. A template therefore does not escape anything itself. If you write HTML outside a template, use `ontsnapHtml` for text and `veiligeLink` for addresses from the same file.

The ticket confirmation template predates this helper and has its own selector in `/backend/src/services/ticketing.ts` (`getEmailContentGenerator`).

## Available Templates

### Ticket Confirmation (`ticket-confirmation.{lang}.ts`)

Sent when a user purchases tickets for a concert.

**Languages:** `nl`, `en`, `de`

**Data Interface:**

```typescript
interface TicketEmailData {
  buyerName: string;
  buyerEmail: string;
  concertName: string;
  concertDate: string;
  concertLocation: string;
  ticketTypeName: string;
  quantity: number;
  orderTotal: number;
  ticketCode: string;
  qrCodeDataUrl: string;
}
```

The interface is in `/backend/src/services/ticketing.ts`, not in `types.ts`.

**Subject:** "Uw tickets voor {concertName}" (NL)

**Content includes:**

- Buyer greeting
- Concert details (name, date, location)
- Ticket information (type, quantity, total)
- Ticket code
- QR code (in HTML version)

### Password Reset (`password-reset.{lang}.ts`)

Sent when a user requests a password reset. Wired up in `sendPasswordResetEmail` in `/backend/src/utils/email.ts`. The `/auth/forgot-password` route places the task `wachtwoordherstel-mail` in the background queue, which sends it (see [ACHTERGRONDTAKEN.md](ACHTERGRONDTAKEN.md)).

```typescript
interface PasswordResetEmailData {
  userName: string;
  resetUrl: string; // link with reset token, valid for 1 hour
}
```

### Welcome (`welcome.{lang}.ts`)

Sent when an admin creates a new user account. Wired up in the `POST /users` route (`/backend/src/routes/users.ts`); failures are logged but never block account creation.

```typescript
interface WelcomeEmailData {
  userName: string;
  associationName: string;
  loginUrl: string;
}
```

### Invitation (`uitnodiging.{lang}.ts`)

Invites someone to join an association with a link. Wired up in `POST /multi-association/invitations`; failures are logged, and the inviter also gets the link in the response.

```typescript
interface UitnodigingEmailData {
  verenigingsnaam: string;
  uitnodiger: string; // name of the person who invites
  aannameUrl: string;
  dagenGeldig: number;
}
```

### Rehearsal Reminder (`rehearsal-reminder.{lang}.ts`)

Reminder for a single upcoming rehearsal. **Not wired to a flow.** Rehearsal reminders do exist, but `/backend/src/scheduler/herinneringen.ts` sends them as notifications with texts of its own (see [below](#e-mails-without-a-template)).

```typescript
interface RehearsalReminderEmailData {
  userName: string;
  rehearsalDate: string; // ISO date
  startTime: string;
  endTime?: string | null;
  location?: string | null;
  orchestraName?: string | null;
  program?: string[]; // pieces on the programme
}
```

### Concert Reminder (`concert-reminder.{lang}.ts`)

Reminder for an upcoming concert (date, location, start time). **Not yet wired to a flow.** Intended integration point: a concert reminder scheduler or the concerts routes (`/backend/src/routes/concerts.ts`).

```typescript
interface ConcertReminderEmailData {
  userName: string;
  concertName: string;
  concertDate: string; // ISO date
  location?: string | null;
  startTime?: string | null; // aanvang
}
```

### Availability Request (`availability-request.{lang}.ts`)

Asks a member to submit their availability for an event. **Not yet wired to a flow.** Intended integration point: the attendance/availability routes once a "request availability" action exists.

```typescript
interface AvailabilityRequestEmailData {
  userName: string;
  eventName: string;
  eventDate: string; // ISO date
  respondUrl: string;
  deadline?: string | null; // ISO date
}
```

### Poll Notification (`poll-notification.{lang}.ts`)

Notifies members of a new poll. **Not yet wired to a flow.** Poll creation (`POST /polls`) sends no e-mail with this template; the existing `POST /polls/:id/remind` route sends a differently-worded _reminder_ to non-voters and keeps its own copy. Intended integration point: poll creation in `/backend/src/routes/polls.ts`.

```typescript
interface PollNotificationEmailData {
  userName: string;
  pollTitle: string;
  deadline?: string | null; // ISO date; poll closing date
  pollUrl: string;
}
```

### Task Assignment (`task-assignment.{lang}.ts`)

Notifies a member that a task has been assigned to them. **Not yet wired to a flow.**

```typescript
interface TaskAssignmentEmailData {
  userName: string;
  taskTitle: string;
  deadline?: string | null; // ISO date
  taskUrl: string;
  assignedBy?: string | null;
}
```

### Account Verification (`account-verification.{lang}.ts`)

Asks a user to verify their e-mail address via a verification link. **Not yet wired to a flow.** There is currently no self-registration/e-mail-verification flow in the backend; integrate this once one exists.

```typescript
interface AccountVerificationEmailData {
  userName: string;
  verificationUrl: string;
}
```

## E-mails Without a Template

These flows have their texts in their own file:

| E-mail                                                             | Where                                                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Notifications, including reminders for rehearsals, polls and tasks | `/backend/src/services/notifications.ts`, `/backend/src/scheduler/herinneringen.ts` |
| Invoice for tickets                                                | `/backend/src/services/kaartfacturen.ts`                                            |
| Credit note after a refund                                         | `/backend/src/services/creditfacturen.ts`                                           |
| Poll reminder sent by hand (Dutch only)                            | `/backend/src/routes/polls.ts`                                                      |
| Mail campaigns                                                     | `/backend/src/routes/email-campaigns.ts`                                            |
| Workflow action "send e-mail"                                      | `/backend/src/services/workflowEngine.ts`                                           |

## Creating New Templates

### 1. Create the template file

Create a new file in `/backend/src/templates/emails/` with the naming convention:

```
{template-name}.{lang}.ts
```

### 2. Template structure

```typescript
import { YourEmailData, EmailContent } from './types';

export function getYourEmailContent(data: YourEmailData): EmailContent {
  const subject = `Your subject line`;

  const text = `
Plain text version of the email.
Include all important information here.
  `;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    /* Inline styles for email compatibility */
  </style>
</head>
<body>
  <!-- HTML version with styling -->
</body>
</html>
  `;

  return { subject, text, html };
}
```

### 3. Best practices

- **Always include plain text:** Some email clients don't render HTML
- **Inline CSS:** Some email clients strip `<style>` tags; make sure the mail stays readable without them
- **Test across clients:** Gmail, Outlook, Apple Mail all render differently
- **Keep it simple:** Avoid complex layouts that may break
- **Include unsubscribe link:** Required for marketing emails (GDPR)
- **Mobile-friendly:** Use responsive design patterns

## Localization

Each template has language-specific versions. When adding a new template:

1. Create the Dutch version first (`template.nl.ts`)
2. Create English version (`template.en.ts`)
3. Create German version (`template.de.ts`)
4. Add the data interface to `types.ts` and a selector function to `index.ts` so callers can pick the variant by language (defaults to `nl`)

## Email Service Integration

Templates are used together with `sendEmail` from `/backend/src/utils/email.ts`:

```typescript
import { sendEmail } from '../utils/email';
import { getPollNotificationEmail } from '../templates/emails';

const { subject, text, html } = getPollNotificationEmail(data, taalVan(user.id));
await sendEmail({
  to: user.email,
  subject,
  text,
  html,
  associationId, // optional: selects the association's SMTP config
});
```

`sendEmail` uses the SMTP server of the association if that is on, otherwise the `SMTP_*` variables of the installation. If neither is set nothing is sent: it logs a warning and returns `true`. It returns `false` when sending fails. An address that the receiving server permanently refuses is recorded and shown to the administrator under Settings (`/backend/src/services/onbezorgbaar.ts`).

Send mail that nobody is waiting for through the background queue, not directly from a request.

## Testing Templates

To preview email templates during development:

1. Use a tool like [Mailtrap](https://mailtrap.io/) or [Mailhog](https://github.com/mailhog/MailHog)
2. Set the `SMTP_*` variables to the test service. A local address works only there, not in the SMTP settings of an association
3. Trigger the email flow in the application
4. Review the rendered email

## Template Status

- [x] Password reset — integrated (`sendPasswordResetEmail` in `/backend/src/utils/email.ts`)
- [x] Welcome email (new user) — integrated (`POST /users` in `/backend/src/routes/users.ts`)
- [x] Invitation — integrated (`POST /multi-association/invitations`)
- [x] Ticket confirmation — integrated (`/backend/src/services/ticketing.ts`)
- [ ] Rehearsal reminder — template ready, not used; reminders go through `herinneringen.ts`
- [ ] Concert reminder — template ready, awaiting a concert reminder flow
- [ ] Availability request — template ready, awaiting an availability request flow
- [ ] Poll notification — template ready, awaiting e-mail notification on poll creation
- [ ] Task assignment — template ready, awaiting e-mail notification on task assignment
- [ ] Account verification — template ready, awaiting a self-registration/verification flow
