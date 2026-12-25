# Error Handling

This guide covers error handling patterns used throughout the Harmonie application, including backend error classes, frontend error boundaries, and monitoring integration.

> Errors coming **from** external services (Spond, Spotify, Apple Music,
> Telegram, WhatsApp) are handled one layer earlier, by the timeout / retry /
> circuit-breaker stack described in [VEERKRACHT.md](VEERKRACHT.md). This
> document covers errors raised and returned by Tutti itself.

## Backend Error Handling

### ApiError Class

The `ApiError` class (`backend/src/middleware/errorHandler.ts`) is the standard way to throw errors in the API:

```typescript
import { ApiError, errors } from '../middleware/errorHandler';

// Throw with custom message
throw new ApiError(400, 'Een e-mailadres is verplicht');

// Use predefined error factories
throw errors.notFound('Gebruiker niet gevonden');
throw errors.forbidden();
throw errors.conflict('Dit item bestaat al');
```

Messages are written in Dutch; see [Error Codes and Translations](#error-codes-and-translations).

### ApiError Properties

```typescript
class ApiError extends Error {
  statusCode: number; // HTTP status code
  message: string; // Error message, in Dutch
  isOperational: boolean; // true = expected error, false = programming error
  code?: string; // Optional fixed code, returned next to the message
}
```

### Predefined Error Factories

| Factory                 | Status Code | Default Message       |
| ----------------------- | ----------- | --------------------- |
| `errors.badRequest()`   | 400         | "Ongeldige aanvraag." |
| `errors.unauthorized()` | 401         | "Niet geautoriseerd." |
| `errors.forbidden()`    | 403         | "Geen toegang."       |
| `errors.notFound()`     | 404         | "Niet gevonden."      |
| `errors.conflict()`     | 409         | "Conflict."           |
| `errors.internal()`     | 500         | "Interne serverfout." |

### Async Handler Wrapper

Use `asyncHandler` to automatically catch Promise rejections:

```typescript
import { asyncHandler } from '../middleware/errorHandler';

router.get(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const user = await findUser(req.params.id);
    if (!user) {
      throw errors.notFound('Gebruiker niet gevonden');
    }
    res.json(user);
  }),
);
```

### Validation

Validate the request with `validate(schema)` (`backend/src/middleware/validate.ts`) and a Zod schema built from the helpers in `backend/src/utils/velden.ts`, not with a series of `if` statements. An invalid request gets a 400 before the handler runs.

### Error Middleware

The central error handler (`errorHandler`) turns every error into a response:

| Error Type                                     | HTTP Status  | Response                                                                                       |
| ---------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------- |
| `ApiError`                                     | As specified | `{ error: message }`, plus `code` if it has one                                                |
| `ZodError`                                     | 400          | `{ error: "Validatiefout.", details: [...] }`, or a message of its own from the schema         |
| `FileValidationError`                          | 400          | `{ error: message }`                                                                           |
| External service unavailable (circuit breaker) | 503          | `{ error: "Een externe dienst reageert nu niet. Probeer het over een paar minuten opnieuw." }` |
| External service gave an unexpected answer     | 502          | `{ error: "Een externe dienst gaf een onverwacht antwoord." }`                                 |
| UNIQUE constraint                              | 409          | `{ error: "Dit item bestaat al." }`                                                            |
| FOREIGN KEY constraint                         | 400          | `{ error: "Ongeldige referentie." }`                                                           |
| Other errors                                   | 500          | `{ error: "Interne serverfout." }`                                                             |

An unknown path under `/api/` ends up in `notFoundHandler`, which returns a 404.

### Error Codes and Translations

The API answers in Dutch, with a fixed code that the frontend uses to translate:

1. The message is in the catalogue `backend/src/fouten/catalogus.ts`, under its code. Variable parts are written as `{{name}}`.
2. The middleware `foutcodes` looks up the message of every error response and adds `code`, plus `gegevens` for the variable parts.
3. The frontend translates the code with `frontend/src/serverfouten/en.json` and `de.json`. This happens in the axios interceptor, so components receive a message in the user's language.

A new message therefore goes in three places: the catalogue and both translation files. `backend/src/__tests__/foutcodes-volledig.test.ts` checks this.

## Frontend Error Handling

### Error Boundary Component

The main `ErrorBoundary` (`frontend/src/components/ErrorBoundary.tsx`) catches React rendering errors:

```tsx
import { ErrorBoundary } from './components/ErrorBoundary';

<ErrorBoundary
  onError={(error, errorInfo) => {
    // Log to analytics or monitoring service
  }}
  onReport={(error) => {
    // Open error report dialog
  }}
  showReportButton
>
  <App />
</ErrorBoundary>;
```

#### ErrorBoundary Props

| Prop               | Type                         | Description                        |
| ------------------ | ---------------------------- | ---------------------------------- |
| `children`         | ReactNode                    | Components to wrap                 |
| `fallback`         | ReactNode                    | Custom fallback UI                 |
| `onError`          | `(error, errorInfo) => void` | Error callback                     |
| `onReport`         | `(error, errorInfo) => void` | Report button callback             |
| `showReportButton` | boolean                      | Show report button (default: true) |
| `onRetry`          | `() => void`                 | Custom retry handler               |

### Section Error Boundary

For isolating errors to specific UI sections (`frontend/src/components/SectionErrorBoundary.tsx`):

```tsx
import { SectionErrorBoundary } from './components/SectionErrorBoundary';

<SectionErrorBoundary sectionName="Music Player" compact>
  <MusicPlayer />
</SectionErrorBoundary>;

// Or use the HOC
import { withSectionErrorBoundary } from './components/SectionErrorBoundary';

const SafeMusicPlayer = withSectionErrorBoundary(MusicPlayer, 'Music Player');
```

#### SectionErrorBoundary Props

| Prop          | Type                                      | Description                                                  |
| ------------- | ----------------------------------------- | ------------------------------------------------------------ |
| `sectionName` | string                                    | Section name for display                                     |
| `compact`     | boolean                                   | Minimal error display                                        |
| `showRetry`   | boolean                                   | Show retry button (default: true)                            |
| `onRetry`     | `() => void`                              | Custom retry handler                                         |
| `fallback`    | ReactNode                                 | Custom fallback UI                                           |
| `resetKey`    | string                                    | Clears the error when it changes (default: the current path) |
| `onError`     | `(error, errorInfo, sectionName) => void` | Error callback                                               |

When a page fails to load because a new version was deployed (a missing chunk), the boundary reloads the page by itself, at most once a minute.

### Toast Notifications

Use toast notifications for user feedback (`frontend/src/utils/toast.ts`):

```typescript
import { showSuccess, showError, showPromise } from '../utils/toast';

// Success notification
showSuccess('Changes saved');

// Error notification
showError('Failed to save changes');

// Promise-based (loading -> success/error)
await showPromise(saveData(), {
  loading: 'Saving...',
  success: 'Saved successfully',
  error: 'Failed to save',
});
```

The same message twice shows one toast. `showUndoToast(message, undoLabel, onUndo)` adds an undo button and stays for eight seconds.

Toast functions include screen reader announcements for accessibility.

### API Error Handling

To show the server's message with a fallback, use `foutmelding` from `frontend/src/utils/foutmelding.ts`:

```typescript
import { foutmelding, foutcode } from '../utils/foutmelding';

try {
  await api.post('/users', data);
} catch (error) {
  // The (translated) message of the server, or the fallback
  showError(foutmelding(error, t('common.error')));

  // The fixed code, for handling a specific case
  if (foutcode(error) === 'OPSLAGLIMIET_BEREIKT') {
    // ...
  }
}
```

`frontend/src/utils/errors.ts` has helpers that look at the HTTP status instead. `frontend/src/utils/errorHandling.ts` has comparable functions with a slightly different signature, plus the class `AppError`; mind which of the two you import.

```typescript
import { getErrorMessage, getErrorCode, getLocalizedErrorMessage } from '../utils/errors';

const message = getErrorMessage(error);
const code = getErrorCode(error); // For example 'UNAUTHORIZED'
const localizedMessage = getLocalizedErrorMessage(error, t, 'en');
```

#### Error Codes

| Code               | Description              |
| ------------------ | ------------------------ |
| `UNAUTHORIZED`     | 401 - Session expired    |
| `FORBIDDEN`        | 403 - Access denied      |
| `NOT_FOUND`        | 404 - Resource not found |
| `CONFLICT`         | 409 - Duplicate entry    |
| `VALIDATION_ERROR` | 422 - Invalid input      |
| `SERVER_ERROR`     | 5xx - Server error       |
| `NETWORK_ERROR`    | No response              |
| `TIMEOUT`          | Request timeout          |
| `UNKNOWN_ERROR`    | Anything else            |

### Error Handler Factory

Create reusable error handlers:

```typescript
import { createErrorHandler } from '../utils/errors';

const handleError = createErrorHandler('UserForm', t, 'en');

try {
  await saveUser();
} catch (error) {
  const message = handleError(error);
  showError(message);
}
```

## Logging Practices

### Backend Logging

Use the Winston logger (`backend/src/logging/logger.ts`):

```typescript
import logger, { logError, logAuth, logSecurity } from '../logging/logger';

// General logging
logger.info('Server started', { port: 3001 });
logger.warn('Deprecated API called', { endpoint: '/v1/users' });
logger.error('Database error', { error: err.message });
logger.debug('Query executed', { sql: query, duration: 15 });

// Structured logging helpers
logError(error, { userId: '123', action: 'save' });
logAuth('login', userId, true, { ip: req.ip });
logSecurity('rate-limit-exceeded', { ip: req.ip, endpoint: '/api/auth' });
```

### Log Levels

| Level   | Use Case                           |
| ------- | ---------------------------------- |
| `error` | Errors requiring attention         |
| `warn`  | Potential issues, deprecated usage |
| `info`  | Important events (startup, auth)   |
| `debug` | Development debugging (dev only)   |

### Log Files (Production)

| File                | Contents              |
| ------------------- | --------------------- |
| `logs/error.log`    | Error-level logs only |
| `logs/combined.log` | All log levels        |
| `logs/access.log`   | HTTP request logs     |

Log files are rotated at 10MB with 5-10 file retention. Secrets and e-mail addresses are masked.

Most routes use the simpler logger in `backend/src/utils/logger.ts`, with the same methods (`info`, `warn`, `error`, `debug`).

## Sentry Integration

### Setup

Sentry is initialized in `backend/src/monitoring/sentry.ts`:

```typescript
import { initSentry, setupGlobalErrorHandlers } from './monitoring/sentry';

// Initialize Sentry (requires SENTRY_DSN env var)
initSentry();

// Set up global handlers for uncaught errors
setupGlobalErrorHandlers();
```

### Manual Error Capture

```typescript
import { captureException, captureMessage, setUserContext } from './monitoring/sentry';

// Set user context after authentication
setUserContext({ id: user.id, email: user.email, role: user.role });

// Capture exception with context
captureException(error, { orderId: '123', action: 'checkout' });

// Capture message
captureMessage('Payment provider timeout', 'warning');
```

### Express Integration

The order of the error middleware in `backend/src/index.ts` matters:

```typescript
// Routes...

app.use('/api/{*pad}', notFoundHandler);
app.use(foutInVerzoek);
app.use(errorLoggerMiddleware);
app.use(sentryErrorHandler);
app.use(errorHandler);
```

### Data Filtering

`filterSentryGebeurtenis` masks sensitive data before an event leaves the server: request headers, cookies, query string and body, extra data, contexts and breadcrumbs, and e-mail addresses in texts. The rules are in `backend/src/utils/maskeren.ts` and also apply to the log files.

Breadcrumbs for `/auth/login` and `/auth/reset-password` are left out entirely.

### Performance Monitoring

Sentry tracks performance in production:

- Traces sample rate: 10% (production), 100% (development)
- HTTP request tracing
- Express middleware timing

## Best Practices

### 1. Use Specific Error Types

```typescript
// Good: Specific error with context
throw errors.notFound('Gebruiker niet gevonden');

// Avoid: Generic errors
throw new Error('Not found');
```

### 2. Handle Errors at Boundaries

```typescript
// API route handler
router.post(
  '/orders',
  asyncHandler(async (req, res) => {
    try {
      const order = await createOrder(req.body);
      res.json(order);
    } catch (error) {
      // Transform domain errors to API errors
      if (error instanceof InsufficientStockError) {
        throw errors.badRequest(error.message);
      }
      throw error; // Let error middleware handle unknown errors
    }
  }),
);
```

### 3. Include Context in Logs

```typescript
// Good: Rich context
logger.error('Order creation failed', {
  orderId,
  userId: req.user!.id,
  items: order.items.length,
  error: error.message,
});

// Avoid: Minimal information
logger.error('Error creating order');
```

### 4. Use Error Boundaries Strategically

```tsx
// Wrap independent sections separately
<Layout>
  <SectionErrorBoundary sectionName="Sidebar">
    <Sidebar />
  </SectionErrorBoundary>

  <SectionErrorBoundary sectionName="Main Content">
    <MainContent />
  </SectionErrorBoundary>
</Layout>
```

### 5. Provide User-Friendly Messages

```typescript
// Backend: a clear Dutch message that is in the catalogue
throw errors.notFound('Gebruiker niet gevonden');

// Frontend: show that message, with a fallback of your own
showError(foutmelding(error, t('common.error')));
```
