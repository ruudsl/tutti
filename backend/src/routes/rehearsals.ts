import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { rrulestr } from 'rrule';
import db from '../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import logger from '../utils/logger';
import { notifyOrchestra } from './notifications';
import type { Rij } from '../database/rijen';
import { z } from 'zod';
import { validate } from '../middleware/validate';
import { getal, id, langeTekst, lijst, tekst, verplicht, verzoek } from '../utils/velden';

const router = Router();

// Roles that can manage rehearsals
const REHEARSAL_MANAGERS = ['admin', 'music_committee', 'conductor'];

/**
 * Hoeveel actieve leden van het orkest nog niets lieten weten (zonder orkest:
 * van de hele vereniging). Spond zet ook een regel voor wie nog niet reageerde,
 * met status `waiting` of `unknown`; die telt hier dus mee.
 */
const GEEN_REACTIE = `(
              SELECT COUNT(*) FROM users lid
              WHERE lid.association_id = r.association_id AND lid.status = 'active' AND lid.deleted_at IS NULL
                AND (r.orchestra_id IS NULL OR EXISTS (
                  SELECT 1 FROM user_orchestras uo WHERE uo.user_id = lid.id AND uo.orchestra_id = r.orchestra_id))
                AND NOT EXISTS (
                  SELECT 1 FROM rehearsal_attendance ra
                  WHERE ra.rehearsal_id = r.id AND ra.user_id = lid.id AND ra.status IN ('accepted', 'declined')))`;

/**
 * Get orchestra IDs that a user belongs to
 */
function getUserOrchestraIds(userId: string): string[] {
  const rows = db.prepare('SELECT orchestra_id FROM user_orchestras WHERE user_id = ?').all(userId) as {
    orchestra_id: string;
  }[];
  return rows.map((r) => r.orchestra_id);
}

/** De toegestane soorten repetitie; type wordt uitgelezen, dus onzin hoort er niet in. */
const REPETITIE_TYPES = ['regular', 'extra', 'cancelled'];

/**
 * De eisen die het aanmaken al stelde, gelden net zo goed bij het bijwerken.
 *
 * Het bijwerken sloeg deze controles over. Een ontbrekende datum liep daardoor
 * door tot de NOT NULL-melding uit de database - een 500, terwijl het verzoek
 * zelf niet klopte - en een onbekend type werd gewoon opgeslagen. Dat laatste
 * is niet onschuldig: het aanwezigheidsoverzicht slaat 'cancelled' over en de
 * melding aan de leden hangt ervan af, dus een repetitie met een onbekend type
 * glipt overal langs.
 */
function bewaakRepetitieVelden(date: unknown, startTime: unknown, endTime: unknown, type: unknown): void {
  if (!date || !startTime || !endTime) {
    throw new ApiError(400, 'Datum, begin- en eindtijd zijn verplicht.');
  }
  if (type && !REPETITIE_TYPES.includes(type as string)) {
    throw new ApiError(400, 'Ongeldig type. Gebruik regular, extra of cancelled.');
  }
}

/** Idem voor een standaard repetitiedag. */
function bewaakStandaardDagVelden(dayOfWeek: unknown, startTime: unknown, endTime: unknown): void {
  if (dayOfWeek === undefined || (dayOfWeek as number) < 0 || (dayOfWeek as number) > 6) {
    throw new ApiError(400, 'Ongeldige dag van de week (0-6).');
  }
  if (!startTime || !endTime) {
    throw new ApiError(400, 'Begin- en eindtijd zijn verplicht.');
  }
}

/**
 * Controleert dat een orkest uit het verzoek bij de eigen vereniging hoort.
 *
 * Het aanmaken deed dit al, het bijwerken niet. Een orkest-id uit de body
 * belandde daar ongezien in de UPDATE, en daarna in notifyOrchestra - die
 * zoekt zijn ontvangers alleen via user_orchestras en filtert niet op
 * vereniging. Een beheerder kon zo meldingen laten bezorgen bij de leden van
 * een orkest van een andere vereniging, en die repetitie ook nog aan dat
 * vreemde orkest hangen.
 */
function bewaakOrkestVanVereniging(orchestraId: unknown, associationId: string | null): void {
  if (!orchestraId) return;

  const orkest = db
    .prepare('SELECT id FROM orchestras WHERE id = ? AND association_id = ?')
    .get(orchestraId, associationId);

  if (!orkest) throw new ApiError(400, 'Orkest niet gevonden.');
}

// ========================
// DEFAULT DAYS (recurring schedule)
// ========================

/**
 * GET /rehearsals/default-days - Get default rehearsal days
 */
router.get(
  '/default-days',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const days = db
      .prepare(
        `
        SELECT dd.id, dd.day_of_week, dd.start_time, dd.end_time, dd.location, dd.orchestra_id,
            o.name as orchestra_name
        FROM rehearsal_default_days dd
        LEFT JOIN orchestras o ON dd.orchestra_id = o.id
        WHERE dd.association_id = ?
        ORDER BY dd.day_of_week, dd.start_time
    `,
      )
      .all(req.user!.associationId);

    res.json(days);
  }),
);

const nieuwDefaultDaysSchema = verzoek({
  dayOfWeek: getal(),
  startTime: tekst(20),
  endTime: tekst(20),
  location: tekst(),
  orchestraId: id(),
});

/**
 * POST /rehearsals/default-days - Add a default rehearsal day
 */
router.post(
  '/default-days',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(nieuwDefaultDaysSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { dayOfWeek, startTime, endTime, location, orchestraId } = req.body;

    bewaakStandaardDagVelden(dayOfWeek, startTime, endTime);
    bewaakOrkestVanVereniging(orchestraId, req.user!.associationId);

    const id = uuidv4();
    db.prepare(
      `
        INSERT INTO rehearsal_default_days (id, association_id, orchestra_id, day_of_week, start_time, end_time, location)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(id, req.user!.associationId, orchestraId || null, dayOfWeek, startTime, endTime, location || null);

    logger.info('Default rehearsal day added', { id, dayOfWeek, orchestraId, associationId: req.user!.associationId });

    res.status(201).json({ id, dayOfWeek, startTime, endTime, location, orchestraId: orchestraId || null });
  }),
);

const wijzigDefaultDaysSchema = verzoek({
  dayOfWeek: getal(),
  startTime: tekst(20),
  endTime: tekst(20),
  location: tekst(),
  orchestraId: id(),
});

/**
 * PUT /rehearsals/default-days/:id - Update a default rehearsal day
 */
router.put(
  '/default-days/:id',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(wijzigDefaultDaysSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { dayOfWeek, startTime, endTime, location, orchestraId } = req.body;

    const existing = db
      .prepare('SELECT id FROM rehearsal_default_days WHERE id = ? AND association_id = ?')
      .get(id, req.user!.associationId) as Pick<Rij<'rehearsal_default_days'>, 'id'> | undefined;
    if (!existing) {
      throw new ApiError(404, 'Standaard repetitiedag niet gevonden.');
    }

    bewaakStandaardDagVelden(dayOfWeek, startTime, endTime);
    bewaakOrkestVanVereniging(orchestraId, req.user!.associationId);

    db.prepare(
      `
        UPDATE rehearsal_default_days
        SET day_of_week = ?, start_time = ?, end_time = ?, location = ?, orchestra_id = ?
        WHERE id = ? AND association_id = ?
    `,
    ).run(dayOfWeek, startTime, endTime, location || null, orchestraId || null, id, req.user!.associationId);

    res.json({ message: 'Standaard repetitiedag bijgewerkt.' });
  }),
);

/**
 * DELETE /rehearsals/default-days/:id - Delete a default rehearsal day
 */
router.delete(
  '/default-days/:id',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    const result = db
      .prepare('DELETE FROM rehearsal_default_days WHERE id = ? AND association_id = ?')
      .run(id, req.user!.associationId);
    if (result.changes === 0) {
      throw new ApiError(404, 'Standaard repetitiedag niet gevonden.');
    }

    res.json({ message: 'Standaard repetitiedag verwijderd.' });
  }),
);

const nieuwGenerateSchema = verzoek({
  startDate: verplicht('Begin- en einddatum zijn verplicht.', 40),
  endDate: verplicht('Begin- en einddatum zijn verplicht.', 40),
});

/**
 * POST /rehearsals/generate - Generate rehearsals for a date range from default days
 */
router.post(
  '/generate',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(nieuwGenerateSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { startDate, endDate } = req.body;

    const defaults = db
      .prepare(
        `
        SELECT day_of_week, start_time, end_time, location, orchestra_id
        FROM rehearsal_default_days
        WHERE association_id = ?
    `,
      )
      .all(req.user!.associationId) as Pick<
      Rij<'rehearsal_default_days'>,
      'day_of_week' | 'start_time' | 'end_time' | 'location' | 'orchestra_id'
    >[];

    if (defaults.length === 0) {
      throw new ApiError(400, 'Geen standaard repetitiedagen ingesteld.');
    }

    // Get existing rehearsals in the range to avoid duplicates (check date + orchestra_id combo)
    const existingRehearsals = db
      .prepare(
        `
        SELECT date, orchestra_id FROM rehearsals
        WHERE association_id = ? AND date >= ? AND date <= ?
    `,
      )
      .all(req.user!.associationId, startDate, endDate) as Pick<Rij<'rehearsals'>, 'date' | 'orchestra_id'>[];

    const existingSet = new Set(existingRehearsals.map((r) => `${r.date}|${r.orchestra_id || ''}`));

    const created: string[] = [];
    const start = new Date(startDate);
    const end = new Date(endDate);

    db.transaction(() => {
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dayOfWeek = d.getDay();
        const dateStr = d.toISOString().split('T')[0];

        const matching = defaults.filter((def) => def.day_of_week === dayOfWeek);
        for (const def of matching) {
          const key = `${dateStr}|${def.orchestra_id || ''}`;
          if (existingSet.has(key)) continue;

          const id = uuidv4();
          db.prepare(
            `
                    INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, location, type, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'regular', ?)
                `,
          ).run(
            id,
            req.user!.associationId,
            def.orchestra_id || null,
            dateStr,
            def.start_time,
            def.end_time,
            def.location,
            req.user!.id,
          );
          created.push(dateStr);
        }
      }
    })();

    logger.info(`Generated ${created.length} rehearsals`, { associationId: req.user!.associationId });

    res.json({ message: `${created.length} repetities aangemaakt.`, count: created.length });
  }),
);

const nieuwRecurringSchema = verzoek({
  rrule: verplicht('RRULE, begintijd en eindtijd zijn verplicht.'),
  startTime: verplicht('RRULE, begintijd en eindtijd zijn verplicht.', 20),
  endTime: verplicht('RRULE, begintijd en eindtijd zijn verplicht.', 20),
  location: tekst(),
  orchestraId: id(),
  until: tekst(40),
});

/**
 * POST /rehearsals/recurring - Create recurring rehearsals from an RRULE
 * Body: { rrule: string, startTime: string, endTime: string, location?: string, orchestraId?: string, until?: string }
 *
 * Example RRULE: "FREQ=WEEKLY;BYDAY=TU;COUNT=10" (every Tuesday for 10 weeks)
 */
router.post(
  '/recurring',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(nieuwRecurringSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { rrule, startTime, endTime, location, orchestraId, until } = req.body;

    bewaakOrkestVanVereniging(orchestraId, req.user!.associationId);

    let parsed: ReturnType<typeof rrulestr>;
    try {
      parsed = rrulestr(rrule);
    } catch {
      throw new ApiError(400, 'Ongeldige RRULE string.');
    }

    // Limit to max 52 occurrences (1 year of weekly) for safety
    const maxOccurrences = 52;
    // Het veld heet "tot en met", dus de einddatum hoort er zelf bij. `new
    // Date('2026-09-28')` is middernacht UTC, en een repetitie die om 19:30 op
    // die dag valt ligt daar ná - die verdween dus stilzwijgend uit de reeks.
    // Vandaar het eind van de dag.
    //
    // Alleen het datumdeel wordt gebruikt. Het invoerveld is `type="date"` en
    // levert dus YYYY-MM-DD, maar er is geen schema dat dat afdwingt: wie een
    // volledige tijdstempel meestuurt zou anders een ongeldige datum opleveren,
    // en `between()` met een Invalid Date geeft geen fout maar een lege reeks.
    const untilDate = until
      ? new Date(`${String(until).slice(0, 10)}T23:59:59.999Z`)
      : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    if (isNaN(untilDate.getTime())) {
      throw new ApiError(400, 'Ongeldige einddatum.');
    }

    const occurrences = parsed.between(new Date(), untilDate, true).slice(0, maxOccurrences);

    if (occurrences.length === 0) {
      throw new ApiError(400, 'Geen repetities gegenereerd. Controleer de RRULE en datumbereik.');
    }

    // Get existing rehearsals to avoid duplicates
    const startDateStr = occurrences[0].toISOString().split('T')[0];
    const endDateStr = occurrences[occurrences.length - 1].toISOString().split('T')[0];

    const existingRehearsals = db
      .prepare(
        `
        SELECT date, orchestra_id FROM rehearsals
        WHERE association_id = ? AND date >= ? AND date <= ?
    `,
      )
      .all(req.user!.associationId, startDateStr, endDateStr) as Pick<Rij<'rehearsals'>, 'date' | 'orchestra_id'>[];

    const existingSet = new Set(existingRehearsals.map((r) => `${r.date}|${r.orchestra_id || ''}`));

    // Create a series ID to link all recurring rehearsals
    const seriesId = uuidv4();
    const created: string[] = [];

    db.transaction(() => {
      for (const occurrence of occurrences) {
        const dateStr = occurrence.toISOString().split('T')[0];
        const key = `${dateStr}|${orchestraId || ''}`;

        if (existingSet.has(key)) continue;

        const id = uuidv4();
        db.prepare(
          `
                INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, location, type, series_id, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'regular', ?, ?)
            `,
        ).run(
          id,
          req.user!.associationId,
          orchestraId || null,
          dateStr,
          startTime,
          endTime,
          location || null,
          seriesId,
          req.user!.id,
        );
        created.push(dateStr);
      }
    })();

    logger.info(`Generated ${created.length} recurring rehearsals from RRULE`, {
      seriesId,
      rrule,
      associationId: req.user!.associationId,
    });

    res.status(201).json({
      message: `${created.length} repetities aangemaakt.`,
      count: created.length,
      seriesId,
      dates: created,
    });
  }),
);

/**
 * DELETE /rehearsals/series/:seriesId - Delete all rehearsals in a recurring series
 */
router.delete(
  '/series/:seriesId',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { seriesId } = req.params;
    const { futureOnly } = req.query;

    let sql = 'DELETE FROM rehearsals WHERE series_id = ? AND association_id = ?';
    const params: unknown[] = [seriesId, req.user!.associationId];

    if (futureOnly === 'true') {
      sql = "DELETE FROM rehearsals WHERE series_id = ? AND association_id = ? AND date >= date('now')";
    }

    // First clean up attendance and pieces for affected rehearsals
    const toDelete = db
      .prepare(
        futureOnly === 'true'
          ? "SELECT id FROM rehearsals WHERE series_id = ? AND association_id = ? AND date >= date('now')"
          : 'SELECT id FROM rehearsals WHERE series_id = ? AND association_id = ?',
      )
      .all(seriesId, req.user!.associationId) as { id: string }[];

    for (const r of toDelete) {
      db.prepare('DELETE FROM rehearsal_attendance WHERE rehearsal_id = ?').run(r.id);
      db.prepare('DELETE FROM rehearsal_pieces WHERE rehearsal_id = ?').run(r.id);
    }

    const result = db.prepare(sql).run(...params);

    res.json({ message: `${result.changes} repetities verwijderd.`, count: result.changes });
  }),
);

// ========================
// REHEARSALS (individual)
// ========================

// ========================
// ATTENDANCE SUMMARY (must be before /:id route)
// ========================

/**
 * GET /rehearsals/attendance/summary - Get attendance summary per person
 * Query params: from (YYYY-MM-DD), to (YYYY-MM-DD), orchestraId (optional)
 */
router.get(
  '/attendance/summary',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const from = (req.query.from as string) || '';
    const to = (req.query.to as string) || '';
    const orchestraId = req.query.orchestraId as string | undefined;

    if (!from || !to) {
      throw new ApiError(400, 'Parameters "from" en "to" zijn verplicht (YYYY-MM-DD).');
    }

    // Get rehearsals in the date range for this association
    let rehearsalQuery = `
        SELECT r.id, r.date, r.orchestra_id, o.name as orchestra_name
        FROM rehearsals r
        LEFT JOIN orchestras o ON r.orchestra_id = o.id
        WHERE r.association_id = ? AND r.date >= ? AND r.date <= ? AND r.type != 'cancelled'
    `;
    const params: unknown[] = [req.user!.associationId, from, to];

    if (orchestraId) {
      rehearsalQuery += ' AND r.orchestra_id = ?';
      params.push(orchestraId);
    }

    rehearsalQuery += ' ORDER BY r.date';

    const rehearsals = db.prepare(rehearsalQuery).all(...params) as any[];
    const rehearsalIds = rehearsals.map((r) => r.id);

    if (rehearsalIds.length === 0) {
      return res.json({ members: [], rehearsalCount: 0, rehearsals: [] });
    }

    // Get all attendance records for these rehearsals
    const placeholders = rehearsalIds.map(() => '?').join(',');
    const attendanceRows = db
      .prepare(
        `
        SELECT ra.rehearsal_id, ra.member_name, ra.spond_member_id, ra.user_id, ra.status
        FROM rehearsal_attendance ra
        WHERE ra.rehearsal_id IN (${placeholders})
    `,
      )
      .all(...rehearsalIds) as Pick<
      Rij<'rehearsal_attendance'>,
      'rehearsal_id' | 'member_name' | 'spond_member_id' | 'user_id' | 'status'
    >[];

    // Aggregate per person (use spond_member_id or member_name as key)
    const memberMap = new Map<
      string,
      {
        name: string;
        spondMemberId: string | null;
        userId: string | null;
        accepted: number;
        declined: number;
        unknown: number;
        total: number;
      }
    >();

    for (const row of attendanceRows) {
      const key = row.spond_member_id || row.member_name;
      if (!memberMap.has(key)) {
        memberMap.set(key, {
          name: row.member_name,
          spondMemberId: row.spond_member_id,
          userId: row.user_id,
          accepted: 0,
          declined: 0,
          unknown: 0,
          total: 0,
        });
      }
      const member = memberMap.get(key)!;
      member.total++;
      if (row.status === 'accepted') member.accepted++;
      else if (row.status === 'declined') member.declined++;
      else member.unknown++;
    }

    // Sort by name
    const members = Array.from(memberMap.values()).sort((a, b) => a.name.localeCompare(b.name));

    res.json({
      members,
      rehearsalCount: rehearsalIds.length,
      from,
      to,
    });
  }),
);

/**
 * GET /rehearsals/upcoming - Get the next N upcoming rehearsals for the authenticated user
 * Filters by today's date and forward, limited to `limit` results (default 3)
 */
router.get(
  '/upcoming',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 3));
    const isManager = REHEARSAL_MANAGERS.includes(req.user!.role);

    let sql = `
        SELECT r.*, u.first_name || ' ' || u.last_name as created_by_name,
            o.name as orchestra_name,
            (SELECT COUNT(*) FROM rehearsal_pieces rp WHERE rp.rehearsal_id = r.id) as piece_count,
            (SELECT COUNT(*) FROM rehearsal_attendance ra WHERE ra.rehearsal_id = r.id AND ra.status = 'accepted') as accepted_count,
            (SELECT COUNT(*) FROM rehearsal_attendance ra WHERE ra.rehearsal_id = r.id AND ra.status = 'declined') as declined_count,
            ${GEEN_REACTIE} as no_response_count,
            -- De eigen aan- of afmelding, zodat een lid dat vanuit de lijst
            -- kan doen in plaats van eerst de repetitie te moeten openen.
            (SELECT ra.status FROM rehearsal_attendance ra WHERE ra.rehearsal_id = r.id AND ra.user_id = ?) as my_status
        FROM rehearsals r
        LEFT JOIN users u ON r.created_by = u.id
        LEFT JOIN orchestras o ON r.orchestra_id = o.id
        WHERE r.association_id = ?
        AND r.date >= date('now')
    `;
    const params: unknown[] = [req.user!.id, req.user!.associationId];

    // Filter by user's orchestras for non-managers
    if (!isManager) {
      const orchestraIds = getUserOrchestraIds(req.user!.id);
      if (orchestraIds.length > 0) {
        const placeholders = orchestraIds.map(() => '?').join(', ');
        sql += ` AND (r.orchestra_id IS NULL OR r.orchestra_id IN (${placeholders}))`;
        params.push(...orchestraIds);
      } else {
        sql += ' AND r.orchestra_id IS NULL';
      }
    }

    sql += ' ORDER BY r.date, r.start_time';
    sql += ' LIMIT ?';
    params.push(limit);

    const rehearsals = db.prepare(sql).all(...params);

    res.json(rehearsals);
  }),
);

/**
 * GET /rehearsals - Get rehearsals (optionally filtered by date range)
 * Regular members only see rehearsals for their orchestras (or orchestra_id=NULL which are for everyone)
 * Managers see all rehearsals
 */
router.get(
  '/',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { startDate, endDate } = req.query;
    const isManager = REHEARSAL_MANAGERS.includes(req.user!.role);

    let sql = `
        SELECT r.*, u.first_name || ' ' || u.last_name as created_by_name,
            o.name as orchestra_name,
            (SELECT COUNT(*) FROM rehearsal_pieces rp WHERE rp.rehearsal_id = r.id) as piece_count,
            (SELECT COUNT(*) FROM rehearsal_attendance ra WHERE ra.rehearsal_id = r.id AND ra.status = 'accepted') as accepted_count,
            (SELECT COUNT(*) FROM rehearsal_attendance ra WHERE ra.rehearsal_id = r.id AND ra.status = 'declined') as declined_count,
            ${GEEN_REACTIE} as no_response_count,
            -- De eigen aan- of afmelding, zodat een lid dat vanuit de lijst
            -- kan doen in plaats van eerst de repetitie te moeten openen.
            (SELECT ra.status FROM rehearsal_attendance ra WHERE ra.rehearsal_id = r.id AND ra.user_id = ?) as my_status
        FROM rehearsals r
        LEFT JOIN users u ON r.created_by = u.id
        LEFT JOIN orchestras o ON r.orchestra_id = o.id
        WHERE r.association_id = ?
    `;
    const params: unknown[] = [req.user!.id, req.user!.associationId];

    // Filter by user's orchestras for non-managers
    if (!isManager) {
      const orchestraIds = getUserOrchestraIds(req.user!.id);
      if (orchestraIds.length > 0) {
        const placeholders = orchestraIds.map(() => '?').join(', ');
        sql += ` AND (r.orchestra_id IS NULL OR r.orchestra_id IN (${placeholders}))`;
        params.push(...orchestraIds);
      } else {
        // User not in any orchestra - only see rehearsals without orchestra
        sql += ' AND r.orchestra_id IS NULL';
      }
    }

    if (startDate) {
      sql += ' AND r.date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      sql += ' AND r.date <= ?';
      params.push(endDate);
    }

    sql += ' ORDER BY r.date, r.start_time';

    const rehearsals = db.prepare(sql).all(...params);

    res.json(rehearsals);
  }),
);

/**
 * GET /rehearsals/:id - Get a single rehearsal with pieces and attendance
 */
router.get(
  '/:id',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    const rehearsal = db
      .prepare(
        `
        SELECT r.*, u.first_name || ' ' || u.last_name as created_by_name,
            o.name as orchestra_name
        FROM rehearsals r
        LEFT JOIN users u ON r.created_by = u.id
        LEFT JOIN orchestras o ON r.orchestra_id = o.id
        WHERE r.id = ? AND r.association_id = ?
    `,
      )
      .get(id, req.user!.associationId) as
      (Rij<'rehearsals'> & { created_by_name: string | null; orchestra_name: string | null }) | undefined;

    if (!rehearsal) {
      throw new ApiError(404, 'Repetitie niet gevonden.');
    }

    const pieces = db
      .prepare(
        `
        SELECT id, title, notes, sort_order
        FROM rehearsal_pieces
        WHERE rehearsal_id = ?
        ORDER BY sort_order
    `,
      )
      .all(id);

    const attendance = db
      .prepare(
        `
        SELECT id, user_id, spond_member_id, member_name, status
        FROM rehearsal_attendance
        WHERE rehearsal_id = ?
        ORDER BY member_name
    `,
      )
      .all(id);

    res.json({ ...rehearsal, pieces, attendance });
  }),
);

const aanmaakSchema = verzoek({
  date: tekst(40),
  startTime: tekst(20),
  endTime: tekst(20),
  location: tekst(),
  type: tekst(50),
  notes: langeTekst(),
  orchestraId: id(),
});

/**
 * POST /rehearsals - Create a rehearsal
 */
router.post(
  '/',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(aanmaakSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { date, startTime, endTime, location, type, notes, orchestraId } = req.body;

    bewaakRepetitieVelden(date, startTime, endTime, type);
    bewaakOrkestVanVereniging(orchestraId, req.user!.associationId);

    const id = uuidv4();
    db.prepare(
      `
        INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, location, type, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      req.user!.associationId,
      orchestraId || null,
      date,
      startTime,
      endTime,
      location || null,
      type || 'regular',
      notes || null,
      req.user!.id,
    );

    logger.info('Rehearsal created', { id, date, type, orchestraId, associationId: req.user!.associationId });

    res.status(201).json({
      id,
      date,
      startTime,
      endTime,
      location,
      type: type || 'regular',
      notes,
      orchestraId: orchestraId || null,
    });

    // Fire-and-forget: notify orchestra members about the new rehearsal
    const rehearsalType = type || 'regular';
    const notifTitle = rehearsalType === 'extra' ? 'Extra repetitie gepland' : 'Nieuwe repetitie gepland';
    const notifBody = `Er is een repetitie gepland op ${date} van ${startTime} tot ${endTime}${location ? ` (${location})` : ''}.`;
    const notifData = { rehearsalId: id, date, type: rehearsalType };

    if (orchestraId) {
      notifyOrchestra(orchestraId, 'rehearsal_change', notifTitle, notifBody, notifData, req.user!.id).catch(
        (err: Error) => logger.error('Failed to send rehearsal_change notification', { error: err.message }),
      );
    } else {
      // No specific orchestra – notify all orchestras in the association
      const orchestras = db
        .prepare('SELECT id FROM orchestras WHERE association_id = ?')
        .all(req.user!.associationId) as { id: string }[];
      for (const orch of orchestras) {
        notifyOrchestra(orch.id, 'rehearsal_change', notifTitle, notifBody, notifData, req.user!.id).catch(
          (err: Error) => logger.error('Failed to send rehearsal_change notification', { error: err.message }),
        );
      }
    }
  }),
);

const wijzigingSchema = verzoek({
  date: tekst(40),
  startTime: tekst(20),
  endTime: tekst(20),
  location: tekst(),
  type: tekst(50),
  notes: langeTekst(),
  orchestraId: id(),
});

/**
 * PUT /rehearsals/:id - Update a rehearsal
 */
router.put(
  '/:id',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(wijzigingSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { date, startTime, endTime, location, type, notes, orchestraId } = req.body;

    const existing = db
      .prepare('SELECT id, orchestra_id, date as existing_date FROM rehearsals WHERE id = ? AND association_id = ?')
      .get(id, req.user!.associationId) as
      (Pick<Rij<'rehearsals'>, 'id' | 'orchestra_id'> & { existing_date: string }) | undefined;
    if (!existing) {
      throw new ApiError(404, 'Repetitie niet gevonden.');
    }

    bewaakRepetitieVelden(date, startTime, endTime, type);
    bewaakOrkestVanVereniging(orchestraId, req.user!.associationId);

    db.prepare(
      `
        UPDATE rehearsals
        SET date = ?, start_time = ?, end_time = ?, location = ?, type = ?, notes = ?, orchestra_id = ?
        WHERE id = ? AND association_id = ?
    `,
    ).run(
      date,
      startTime,
      endTime,
      location || null,
      type || 'regular',
      notes || null,
      orchestraId || null,
      id,
      req.user!.associationId,
    );

    res.json({ message: 'Repetitie bijgewerkt.' });

    // Fire-and-forget: notify orchestra members about the rehearsal change
    const updatedType = type || 'regular';
    const effectiveOrchestraId = orchestraId || existing.orchestra_id || null;
    const updatedDate = date || existing.existing_date;

    let updateNotifTitle: string;
    let updateNotifBody: string;
    if (updatedType === 'cancelled') {
      updateNotifTitle = 'Repetitie geannuleerd';
      updateNotifBody = `De repetitie van ${updatedDate} is geannuleerd.`;
    } else {
      updateNotifTitle = 'Repetitie gewijzigd';
      updateNotifBody = `De repetitie van ${updatedDate} is gewijzigd: ${startTime}–${endTime}${location ? ` (${location})` : ''}.`;
    }
    const updateNotifData = { rehearsalId: id, date: updatedDate, type: updatedType };

    if (effectiveOrchestraId) {
      notifyOrchestra(
        effectiveOrchestraId,
        'rehearsal_change',
        updateNotifTitle,
        updateNotifBody,
        updateNotifData,
        req.user!.id,
      ).catch((err: Error) => logger.error('Failed to send rehearsal_change notification', { error: err.message }));
    } else {
      const orchestras = db
        .prepare('SELECT id FROM orchestras WHERE association_id = ?')
        .all(req.user!.associationId) as { id: string }[];
      for (const orch of orchestras) {
        notifyOrchestra(
          orch.id,
          'rehearsal_change',
          updateNotifTitle,
          updateNotifBody,
          updateNotifData,
          req.user!.id,
        ).catch((err: Error) => logger.error('Failed to send rehearsal_change notification', { error: err.message }));
      }
    }
  }),
);

/**
 * DELETE /rehearsals/:id - Delete a rehearsal
 */
router.delete(
  '/:id',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    // First verify the rehearsal exists and belongs to this association
    const rehearsal = db
      .prepare('SELECT id FROM rehearsals WHERE id = ? AND association_id = ?')
      .get(id, req.user!.associationId) as Pick<Rij<'rehearsals'>, 'id'> | undefined;
    if (!rehearsal) {
      throw new ApiError(404, 'Repetitie niet gevonden.');
    }

    // Explicitly clean up related records before deleting
    db.prepare('DELETE FROM rehearsal_attendance WHERE rehearsal_id = ?').run(id);
    db.prepare('DELETE FROM rehearsal_pieces WHERE rehearsal_id = ?').run(id);
    db.prepare('DELETE FROM rehearsals WHERE id = ?').run(id);

    res.json({ message: 'Repetitie verwijderd.' });
  }),
);

// ========================
// REHEARSAL PIECES
// ========================

const wijzigPiecesSchema = verzoek({
  pieces: lijst(z.object({ title: tekst(), notes: langeTekst() }), 'Stukken moeten een array zijn.'),
});

/**
 * PUT /rehearsals/:id/pieces - Set pieces for a rehearsal (replaces all)
 */
router.put(
  '/:id/pieces',
  authenticateToken,
  requireRole(...REHEARSAL_MANAGERS),
  validate(wijzigPiecesSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { pieces } = req.body;

    const existing = db
      .prepare('SELECT id FROM rehearsals WHERE id = ? AND association_id = ?')
      .get(id, req.user!.associationId) as Pick<Rij<'rehearsals'>, 'id'> | undefined;
    if (!existing) {
      throw new ApiError(404, 'Repetitie niet gevonden.');
    }

    // Delete existing pieces
    db.prepare('DELETE FROM rehearsal_pieces WHERE rehearsal_id = ?').run(id);

    // Insert new pieces
    const insertStmt = db.prepare(`
        INSERT INTO rehearsal_pieces (id, rehearsal_id, title, notes, sort_order)
        VALUES (?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (!piece.title) continue;
      insertStmt.run(uuidv4(), id, piece.title, piece.notes || null, i);
    }

    logger.info('Rehearsal pieces updated', { rehearsalId: id, pieceCount: pieces.length });

    res.json({ message: 'Repertoire bijgewerkt.' });
  }),
);

export default router;
