/**
 * Een live verbinding sluit op het moment dat haar token verloopt. Een
 * API-verzoek met dat token krijgt dan een 401; een verbinding die al
 * openstond bleef gewoon berichten ontvangen.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import type { Server } from 'socket.io';
import './setup';
import config from '../config';
import { authenticeerSocket, AuthenticatedSocket, behandelVerbinding } from '../websocket';
import { createTestEnvironment, TestUser } from './testUtils';

const MINUUT = 60 * 1000;
const DAG = 24 * 60 * MINUUT;

let lid: TestUser;

beforeEach(() => {
  lid = createTestEnvironment().memberUser;
  vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

function verbind(looptijdMs?: number) {
  const token = jwt.sign(
    { id: lid.id, email: lid.email, role: lid.role, associationId: lid.associationId },
    config.jwtSecret,
    looptijdMs === undefined ? {} : { expiresIn: looptijdMs / 1000 },
  );
  const bijVerbreken: (() => void)[] = [];
  const disconnect = vi.fn(() => bijVerbreken.forEach((doe) => doe()));
  const socket = {
    handshake: { auth: { token }, headers: { 'user-agent': 'test' }, address: '127.0.0.1' },
    join: vi.fn(),
    on: (naam: string, doe: () => void) => naam === 'disconnect' && bijVerbreken.push(doe),
    disconnect,
  } as unknown as AuthenticatedSocket;
  let fout: Error | undefined;
  authenticeerSocket(socket, (f) => (fout = f));
  expect(fout).toBeUndefined();
  behandelVerbinding({ to: () => ({ emit: vi.fn() }) } as unknown as Server, socket);
  return { disconnect };
}

describe('een live verbinding', () => {
  it('sluit als het token verloopt, en niet eerder', () => {
    const { disconnect } = verbind(60 * MINUUT);

    vi.advanceTimersByTime(59 * MINUUT);
    expect(disconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(MINUUT);
    expect(disconnect).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('sluit ook op tijd bij een looptijd die langer is dan een timer aankan', () => {
    const { disconnect } = verbind(60 * DAG);

    vi.advanceTimersByTime(59 * DAG);
    expect(disconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(DAG);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('laat geen wekker achter als de verbinding eerder sluit', () => {
    const { disconnect } = verbind(60 * MINUUT);
    expect(vi.getTimerCount()).toBe(1);

    disconnect();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('blijft open bij een token zonder einde', () => {
    const { disconnect } = verbind();

    vi.advanceTimersByTime(365 * DAG);

    expect(disconnect).not.toHaveBeenCalled();
  });
});
