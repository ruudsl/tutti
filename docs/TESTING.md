# Testing Guide

This document describes the testing strategy, tools, and practices used in the Harmonie Muziek application.

## Test Stack

### Frontend Testing

- **Vitest** - Fast unit test runner with native ESM support
- **React Testing Library** - Testing utilities focused on user behavior
- **jest-dom** - Custom DOM element matchers
- **jsdom** - DOM implementation for Node.js

### Backend Testing

- **Vitest** - Unit and integration testing
- **In-memory SQLite** - Isolated test database
- **Mocked dependencies** - Email, logging, and audit trails

### End-to-End Testing

- **Playwright** - Cross-browser E2E testing

## Running Tests

### All Tests

```bash
# Run all unit tests (frontend + backend)
npm run test

# Run all tests including E2E
npm run test:all
```

### Frontend Tests

```bash
# Run frontend tests once
npm run test:frontend

# Run in watch mode
npm run test:watch --workspace=frontend
```

### Backend Tests

```bash
# Run backend tests once
npm run test:backend

# Run in watch mode
npm run test:watch --workspace=backend

# Run with coverage
npm run test:coverage --workspace=backend

# Run integration tests only
# (the script test:integration uses an option that Vitest no longer knows)
cd backend && npx vitest run src/__tests__/integration
```

### E2E Tests

Playwright starts the application itself, but needs its own database. Seed it with the servers off, and use the same `DB_PATH` for the tests; never your development database:

```bash
export DB_PATH=/tmp/harmonie-e2e/harmonie-e2e.db
npm run seed:e2e --workspace=backend

# Run E2E tests headless
npm run test:e2e

# Run with UI mode (interactive)
npm run test:e2e:ui

# Run with browser visible
npm run test:e2e:headed
```

Locally the tests run in Chromium, Firefox, WebKit and two mobile viewports; add `--project=chromium` for one browser. CI runs only Chromium.

## Configuration Files

### Frontend (`frontend/vitest.config.ts`)

```typescript
export default defineConfig({
  plugins: [react(), tekstenKern()],
  resolve: {
    alias: {
      // vite-plugin-pwa does not run in tests
      'virtual:pwa-register/react': path.resolve(__dirname, 'src/test/pwa-register-stub.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: false,
    // plus coverage, see below
  },
});
```

### Backend (`backend/vitest.config.ts`)

```typescript
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    setupFiles: ['src/__tests__/setup.ts'],
    testTimeout: 10000,
    hookTimeout: 10000,
    fileParallelism: true, // Every file has its own in-memory database
    isolate: true,
    // plus coverage, see below
  },
});
```

## Writing Unit Tests

### Frontend Component Test

```typescript
// src/components/__tests__/Pagination.test.tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { Pagination } from '../Pagination';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('Pagination', () => {
  it('toont de paginanummers', () => {
    render(<Pagination page={1} totalPages={3} onPageChange={vi.fn()} />);

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('meldt de gekozen pagina', async () => {
    const onPageChange = vi.fn();
    render(<Pagination page={1} totalPages={3} onPageChange={onPageChange} />);

    await userEvent.click(screen.getByText('3'));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });
});
```

### Frontend Hook Test

```typescript
// src/hooks/__tests__/useDebounce.test.ts
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useDebounce } from '../useDebounce';

describe('useDebounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns initial value immediately', () => {
    const { result } = renderHook(() => useDebounce('test', 500));
    expect(result.current).toBe('test');
  });

  it('debounces value changes', () => {
    const { result, rerender } = renderHook(({ value }) => useDebounce(value, 500), {
      initialProps: { value: 'initial' },
    });

    rerender({ value: 'updated' });
    expect(result.current).toBe('initial');

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(result.current).toBe('updated');
  });
});
```

### Backend Route Test

`createTestEnvironment()` from `backend/src/__tests__/testUtils.ts` creates an association with an admin, a member and a music committee member, each with a token. `testApp.ts` is an Express app with the most used routers; for a router that is not in it, build a small app in the test itself.

```typescript
// src/__tests__/routes/auth.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../testApp';
import { createTestEnvironment } from '../testUtils';

describe('Inloggen', () => {
  let env: ReturnType<typeof createTestEnvironment>;

  beforeEach(() => {
    env = createTestEnvironment();
  });

  it('geeft een token bij de juiste gegevens', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: env.memberUser.email,
      password: env.memberUser.password,
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('token');
  });

  it('weigert een onjuist wachtwoord', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: env.memberUser.email,
      password: 'onjuist-wachtwoord',
    });

    expect(response.status).toBe(401);
  });
});
```

## Writing Integration Tests

Integration tests verify that multiple components work together correctly.

```typescript
// src/__tests__/integration/tenant-isolation.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../testApp';
import { createTestAssociation, createTestEnvironment, createTestOrchestra } from '../testUtils';

describe('Tenant Isolation', () => {
  let env: ReturnType<typeof createTestEnvironment>;
  let otherAssociationId: string;

  beforeEach(() => {
    env = createTestEnvironment();
    otherAssociationId = createTestAssociation().id;
    createTestOrchestra(otherAssociationId);
  });

  it('should not allow access to other association data', async () => {
    const response = await request(app).get('/api/orchestras').set('Authorization', `Bearer ${env.adminToken}`);

    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain(otherAssociationId);
  });
});
```

## Test Setup Files

### Frontend Setup (`frontend/src/test/setup.ts`)

```typescript
import '@testing-library/jest-dom/vitest';
```

### Backend Setup (`backend/src/__tests__/setup.ts`)

Key features:

- Mocks the database module with an in-memory SQLite instance
- Mocks email utilities to prevent actual email sending
- Mocks logging to reduce test noise
- Mocks audit logging
- Resets database state, circuit breakers and login delays before each test
- Blocks real network traffic for addresses entered by users

```typescript
// Mock email utility
vi.mock('../utils/email', () => ({
  sendEmail: vi.fn().mockResolvedValue(true),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(true),
}));

// Mock logger
vi.mock('../utils/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

beforeEach(async () => {
  await testDb.reset(); // Clean state for each test
});
```

## Code Coverage

```bash
# Backend
npm run test:coverage

# Frontend
cd frontend && npx vitest run --coverage
```

The reports are generated in `coverage/` in the workspace. All source files count, including files that no test touches. A run fails below these thresholds:

|          | Statements | Branches | Functions | Lines |
| -------- | ---------- | -------- | --------- | ----- |
| Backend  | 82%        | 74%      | 83%       | 82%   |
| Frontend | 80%        | 71%      | 74%       | 80%   |

## CI/CD Testing

Tests run automatically on every pull request and on every push to `main` (`.github/workflows/ci.yml`):

1. **Lint** - ESLint and the Prettier format check
2. **Backend** - Type check and all backend tests, including the integration tests, with coverage
3. **Frontend** - Type check, tests with coverage, and a production build
4. **E2E Tests** - Playwright on Chromium, against a freshly seeded database
5. **Security, Docker and Lighthouse** - `npm audit`, building the images, and the Lighthouse check

### Running CI Checks Locally

```bash
# Lint
npm run lint

# Format check (npm run format rewrites the files instead)
npx prettier --check .

# All tests
npm run test:all
```

## Best Practices

### General

1. Keep tests focused on a single behavior
2. Use descriptive test names that explain the expected behavior; new test names are in Dutch
3. Arrange-Act-Assert pattern for test structure
4. Avoid testing implementation details
5. A bug fix gets a test that fails without the fix
6. Tests do not depend on each other's order or on the network

### Frontend

1. Test user interactions, not implementation
2. Use `screen.getByRole()` over `getByTestId()` when possible
3. Mock API calls at the fetch/axios level
4. Test accessibility where relevant

### Backend

1. Use the test database setup for route tests
2. Create your data in `beforeEach`; the setup file has already emptied the database
3. Test both success and error cases
4. Verify authorization and tenant isolation

### Mocking

```typescript
// Mock a module
vi.mock('../api', () => ({
  fetchUsers: vi.fn().mockResolvedValue([]),
}));

// Mock a function
const onSubmit = vi.fn();

// Spy on a method
vi.spyOn(console, 'error').mockImplementation(() => {});
```

## Test File Organization

```
frontend/src/
  __tests__/                 # routes, app shell and the API layer
  components/__tests__/
  context/__tests__/
  hooks/__tests__/
  lib/__tests__/
    nepIdb.ts                # nabootsing van IndexedDB voor de offline opslag
  pages/__tests__/
  utils/__tests__/
  test/
    setup.ts
    accessibility.test.tsx

backend/src/
  __tests__/
    setup.ts                 # runs before every test file
    testDb.ts                # in-memory database with the real schema
    testApp.ts               # Express app for route tests
    testUtils.ts             # createTestEnvironment() and other helpers
    integration/
    middleware/
    migrations/
    routes/
    scheduler/
    services/
    taken/
    ...
  middleware/__tests__/
  routes/__tests__/

e2e/
  *.spec.ts
  hulpfuncties.ts
```

A test file is named after the behavior it covers, not after the source file: `accounting-verenigingsgrens.test.ts`, not `accounting2.test.ts`.
