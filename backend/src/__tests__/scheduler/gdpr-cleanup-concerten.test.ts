/**
 * De prullenbak wist na dertig dagen, maar niet de boekhouding.
 *
 * Een concert neemt bij het wissen zijn bestellingen en facturen mee. Een
 * vereniging moet die zeven jaar bewaren, ook als iemand het concert weggooit.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../testDb';
import { purgeSoftDeleted } from '../../scheduler/gdpr-cleanup';
import { createTestEnvironment } from '../testUtils';

let verenigingId: string;

function verwijderdConcert(): string {
  const id = uuidv4();
  db.prepare("INSERT INTO concerts (id, association_id, name, date, deleted_at) VALUES (?, ?, 'Concert', ?, ?)").run(
    id,
    verenigingId,
    '2025-01-01',
    '2025-02-01T00:00:00.000Z',
  );
  return id;
}

function bestelling(concertId: string, betaaldOp: string | null): void {
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, status, buyer_name, buyer_email, paid_at)
     VALUES (?, ?, 10, ?, 'Koper', 'koper@example.com', ?)`,
  ).run(uuidv4(), concertId, betaaldOp ? 'paid' : 'expired', betaaldOp);
}

const bestaat = (id: string) => db.prepare('SELECT 1 FROM concerts WHERE id = ?').get(id) !== undefined;

beforeEach(() => {
  verenigingId = createTestEnvironment().association.id;
});

describe('verwijderde concerten definitief wissen', () => {
  it('bewaart een concert met een betaalde bestelling', () => {
    const concert = verwijderdConcert();
    bestelling(concert, '2024-12-01T00:00:00.000Z');

    purgeSoftDeleted();

    expect(bestaat(concert)).toBe(true);
  });

  it('wist een concert zonder verkoop of met alleen verlopen bestellingen', () => {
    const zonder = verwijderdConcert();
    const verlopen = verwijderdConcert();
    bestelling(verlopen, null);

    purgeSoftDeleted();

    expect(bestaat(zonder)).toBe(false);
    expect(bestaat(verlopen)).toBe(false);
  });
});
