/**
 * Wat een open verbinding mag sturen, en naar wie: chat alleen naar de eigen
 * vereniging of een orkest waar iemand in speelt, zitplaatsen alleen door wie
 * ze ook via de API mag wijzigen.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Server } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import './setup';
import db from '../database/connection';
import { generateToken } from '../middleware/auth';
import { authenticeerSocket, AuthenticatedSocket, behandelVerbinding } from '../websocket';
import { createTestAssociation, createTestEnvironment, createTestOrchestra, TestUser } from './testUtils';

let vereniging: { id: string };
let andere: { id: string };
let lid: TestUser;
let beheerder: TestUser;

beforeEach(() => {
  const omgeving = createTestEnvironment();
  vereniging = omgeving.association;
  lid = omgeving.memberUser;
  beheerder = omgeving.adminUser;
  andere = createTestAssociation({ name: 'Buren' });
});

/** Een aangemelde verbinding; `verstuurd` houdt bij wat naar welke kamer ging. */
function verbind(gebruiker: TestUser) {
  const verstuurd: { kamer: string; naam: string; inhoud: any }[] = [];
  const naar = (kamer: string) => ({
    emit: (naam: string, inhoud: unknown) => verstuurd.push({ kamer, naam, inhoud }),
  });
  const luisteraars = new Map<string, (gegevens: unknown) => void>();
  const kamers: string[] = [];
  const socket = {
    handshake: {
      auth: { token: generateToken({ ...gebruiker, association_id: gebruiker.associationId }) },
      headers: { 'user-agent': 'test' },
      address: '127.0.0.1',
    },
    join: (kamer: string) => kamers.push(kamer),
    on: (naam: string, doe: (gegevens: unknown) => void) => luisteraars.set(naam, doe),
    to: naar,
    emit: vi.fn(),
  };
  authenticeerSocket(socket as unknown as AuthenticatedSocket, (fout) => expect(fout).toBeUndefined());
  behandelVerbinding({ to: naar } as unknown as Server, socket as unknown as AuthenticatedSocket);
  return {
    verstuurd,
    kamers,
    fouten: socket.emit,
    stuur: (naam: string, gegevens: unknown) => luisteraars.get(naam)!(gegevens),
  };
}

function speelIn(gebruiker: TestUser, associationId: string): string {
  const orkest = createTestOrchestra(associationId);
  db.prepare('INSERT INTO user_orchestras (user_id, orchestra_id) VALUES (?, ?)').run(gebruiker.id, orkest.id);
  return orkest.id;
}

const aantalBerichten = () => (db.prepare('SELECT COUNT(*) AS n FROM chat_messages').get() as { n: number }).n;

describe('chat over een open verbinding', () => {
  it('stuurt een bericht naar de eigen vereniging of het eigen orkest en bewaart het', () => {
    const orkest = speelIn(lid, vereniging.id);
    const verbinding = verbind(lid);

    verbinding.stuur('chat:message', { content: 'Hallo allemaal' });
    verbinding.stuur('chat:message', { content: 'Hallo orkest', orchestraId: orkest });
    verbinding.stuur('chat:typing', { orchestraId: orkest, isTyping: true });

    expect(verbinding.verstuurd.map(({ kamer, naam }) => [kamer, naam])).toEqual([
      [`association:${vereniging.id}`, 'chat:message'],
      [`orchestra:${orkest}`, 'chat:message'],
      [`orchestra:${orkest}`, 'chat:typing'],
    ]);
    expect(aantalBerichten()).toBe(2);
  });

  it('weigert een orkest waar iemand niet in speelt, van binnen of buiten de vereniging', () => {
    const eigen = createTestOrchestra(vereniging.id).id;
    const vreemd = createTestOrchestra(andere.id).id;
    const verbinding = verbind(lid);

    for (const orchestraId of [eigen, vreemd]) {
      verbinding.stuur('chat:message', { content: 'Hallo', orchestraId });
      verbinding.stuur('chat:typing', { orchestraId, isTyping: true });
    }

    expect(verbinding.verstuurd).toEqual([]);
    expect(aantalBerichten()).toBe(0);
    expect(verbinding.fouten).toHaveBeenCalledTimes(2);
  });

  it('luistert alleen mee bij orkesten van de vereniging waarin iemand is aangemeld', () => {
    const eigen = speelIn(lid, vereniging.id);
    const elders = speelIn(lid, andere.id);
    const verbinding = verbind(lid);

    expect(verbinding.kamers).toContain(`orchestra:${eigen}`);
    expect(verbinding.kamers).not.toContain(`orchestra:${elders}`);

    verbinding.stuur('chat:message', { content: 'Hallo', orchestraId: elders });
    expect(verbinding.verstuurd).toEqual([]);
  });

  it('kijkt per bericht: wie intussen uit het orkest is, kan er niets meer heen sturen', () => {
    const orkest = speelIn(lid, vereniging.id);
    const verbinding = verbind(lid);
    db.prepare('DELETE FROM user_orchestras WHERE user_id = ?').run(lid.id);

    verbinding.stuur('chat:message', { content: 'Hallo', orchestraId: orkest });
    expect(verbinding.verstuurd).toEqual([]);
  });

  it('blijft overeind bij een bericht zonder bruikbare inhoud', () => {
    const verbinding = verbind(lid);
    for (const onzin of [undefined, null, 'tekst', {}, { content: '  ' }, { content: { a: 1 } }]) {
      verbinding.stuur('chat:message', onzin);
      verbinding.stuur('chat:typing', onzin);
      verbinding.stuur('seating:update', onzin);
      verbinding.stuur('presence:update', onzin);
    }
    expect(verbinding.verstuurd).toEqual([]);
    expect(aantalBerichten()).toBe(0);
  });
});

describe('zitplaatsen over een open verbinding', () => {
  function concertVan(associationId: string): string {
    const id = uuidv4();
    db.prepare("INSERT INTO concerts (id, association_id, name, date) VALUES (?, ?, 'Concert', '2027-01-01')").run(
      id,
      associationId,
    );
    return id;
  }

  it('meldt een wijziging van de beheerder aan de eigen vereniging', () => {
    const concertId = concertVan(vereniging.id);
    const verbinding = verbind(beheerder);
    verbinding.stuur('seating:update', { concertId, seatId: 's1', userId: null });

    expect(verbinding.verstuurd).toHaveLength(1);
    expect(verbinding.verstuurd[0]).toMatchObject({
      kamer: `association:${vereniging.id}`,
      naam: 'seating:updated',
      inhoud: { concertId, seatId: 's1', userId: null, updatedBy: beheerder.id },
    });
  });

  it('negeert een gewoon lid, en een concert van een andere vereniging', () => {
    const vanLid = verbind(lid);
    vanLid.stuur('seating:update', { concertId: concertVan(vereniging.id), seatId: 's1', userId: null });
    const vanBeheerder = verbind(beheerder);
    vanBeheerder.stuur('seating:update', { concertId: concertVan(andere.id), seatId: 's1', userId: null });

    expect([...vanLid.verstuurd, ...vanBeheerder.verstuurd]).toEqual([]);
  });
});
