/** Klanten en leveranciers. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { eisEigenId } from './hulp';
import type { Rij } from '../../database/rijen';
import { validate } from '../../middleware/validate';
import { inCentenOfLeeg, uitCentenOfLeeg } from '../../utils/centen';
import { bedragOfLeeg, getal, id, keuze, tekst, verplicht, verzoek, vlag } from '../../utils/velden';

const router = Router();

/**
 * De soorten relatie die accounting_relations.relation_type toelaat.
 *
 * De kolom heeft een CHECK-beperking op deze drie waarden, maar de routes
 * namen relationType ongecontroleerd uit de aanvraag over. Alles daarbuiten
 * liep daardoor stuk op die beperking, en dat komt als 500 naar buiten in
 * plaats van als 400: een fout van de aanvraag werd gemeld als een fout van de
 * server. 'debtor' en 'creditor' liggen bovendien voor de hand - zo heet het
 * scherm - en gaven precies dat.
 */
const RELATIESOORTEN = ['customer', 'supplier', 'both'] as const;

// =====================================================
// RELATIONS (DEBTORS/CREDITORS)
// =====================================================

router.get(
  '/relations',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const relations = db
      .prepare(
        `
        SELECT ar.*, u.first_name || ' ' || u.last_name AS user_name
        FROM accounting_relations ar
        LEFT JOIN users u ON ar.user_id = u.id
        WHERE ar.association_id = ?
        ORDER BY ar.name
    `,
      )
      .all(associationId);

    res.json(
      relations.map((r) => ({
        id: r.id,
        relationType: r.relation_type,
        userId: r.user_id,
        userName: r.user_name,
        contactId: r.contact_id,
        relationNumber: r.relation_number,
        name: r.name,
        email: r.email,
        phone: r.phone,
        addressLine: r.address_line,
        postalCode: r.postal_code,
        city: r.city,
        country: r.country,
        iban: r.iban,
        vatNumber: r.vat_number,
        paymentTermDays: r.payment_term_days,
        receivableAccountId: r.receivable_account_id,
        payableAccountId: r.payable_account_id,
        creditLimit: uitCentenOfLeeg(r.credit_limit_cents),
        balance: uitCentenOfLeeg(r.balance_cents),
        isActive: !!r.is_active,
        createdAt: r.created_at,
      })),
    );
  }),
);

const nieuwRelationsSchema = verzoek({
  relationType: keuze(
    RELATIESOORTEN,
    `Onbekend relatiesoort. Kies uit: ${RELATIESOORTEN.join(', ')}.`,
    'Type en naam zijn verplicht.',
  ),
  name: verplicht('Type en naam zijn verplicht.'),
  email: tekst(),
  phone: tekst(),
  addressLine: tekst(),
  postalCode: tekst(),
  city: tekst(),
  country: tekst(),
  iban: tekst(),
  vatNumber: tekst(),
  paymentTermDays: getal(),
  userId: id(),
  contactId: id(),
});

router.post(
  '/relations',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwRelationsSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    const {
      relationType,
      name,
      email,
      phone,
      addressLine,
      postalCode,
      city,
      country,
      iban,
      vatNumber,
      paymentTermDays,
      userId,
      contactId,
    } = req.body;

    // Een relatie koppelen aan een lid of contact van een andere vereniging
    // maakt van hun naam- en adresgegevens daar een lek.
    eisEigenId('user', userId, associationId, 'Onbekend lid.');
    eisEigenId('contact', contactId, associationId, 'Onbekend contact.');

    const relationId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO accounting_relations (id, association_id, relation_type, name, email, phone, address_line, postal_code, city, country, iban, vat_number, payment_term_days, user_id, contact_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      relationId,
      associationId,
      relationType,
      name,
      email || null,
      phone || null,
      addressLine || null,
      postalCode || null,
      city || null,
      country || 'NL',
      iban || null,
      vatNumber || null,
      paymentTermDays || 30,
      userId || null,
      contactId || null,
      now,
      now,
    );

    res.status(201).json({ id: relationId, message: 'Relatie aangemaakt.' });
  }),
);

// Een enkele relatie, in dezelfde vorm als het overzicht hierboven. De PUT en
// de DELETE eronder bestonden al; het detail ontbrak.
router.get(
  '/relations/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const r = db
      .prepare(
        `
        SELECT ar.*, u.first_name || ' ' || u.last_name AS user_name
        FROM accounting_relations ar
        LEFT JOIN users u ON ar.user_id = u.id
        WHERE ar.id = ? AND ar.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as (Rij<'accounting_relations'> & { user_name: string | null }) | undefined;

    if (!r) throw new ApiError(404, 'Relatie niet gevonden.');

    res.json({
      id: r.id,
      relationType: r.relation_type,
      userId: r.user_id,
      userName: r.user_name,
      contactId: r.contact_id,
      relationNumber: r.relation_number,
      name: r.name,
      email: r.email,
      phone: r.phone,
      addressLine: r.address_line,
      postalCode: r.postal_code,
      city: r.city,
      country: r.country,
      iban: r.iban,
      vatNumber: r.vat_number,
      paymentTermDays: r.payment_term_days,
      receivableAccountId: r.receivable_account_id,
      payableAccountId: r.payable_account_id,
      creditLimit: uitCentenOfLeeg(r.credit_limit_cents),
      balance: uitCentenOfLeeg(r.balance_cents),
      isActive: !!r.is_active,
      createdAt: r.created_at,
    });
  }),
);

const wijzigRelationsSchema = verzoek({
  relationType: keuze(RELATIESOORTEN, `Onbekend relatiesoort. Kies uit: ${RELATIESOORTEN.join(', ')}.`).optional(),
  name: tekst(),
  email: tekst(),
  phone: tekst(),
  addressLine: tekst(),
  postalCode: tekst(),
  city: tekst(),
  country: tekst(),
  iban: tekst(),
  vatNumber: tekst(),
  paymentTermDays: getal(),
  creditLimit: bedragOfLeeg(),
  isActive: vlag(),
});

router.put(
  '/relations/:id',
  authenticateToken,
  requireRole('admin'),
  validate(wijzigRelationsSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const relation = db
      .prepare('SELECT id FROM accounting_relations WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId);
    if (!relation) throw new ApiError(404, 'Relatie niet gevonden.');

    const updates: string[] = [];
    const params: unknown[] = [];

    const fields = [
      'relation_type',
      'name',
      'email',
      'phone',
      'address_line',
      'postal_code',
      'city',
      'country',
      'iban',
      'vat_number',
      'payment_term_days',
      'credit_limit_cents',
      'is_active',
    ];
    const bodyFields = [
      'relationType',
      'name',
      'email',
      'phone',
      'addressLine',
      'postalCode',
      'city',
      'country',
      'iban',
      'vatNumber',
      'paymentTermDays',
      'creditLimit',
      'isActive',
    ] as const;

    fields.forEach((f, i) => {
      if (req.body[bodyFields[i]] !== undefined) {
        updates.push(`${f} = ?`);
        const waarde = req.body[bodyFields[i]];
        params.push(f === 'credit_limit_cents' ? inCentenOfLeeg(waarde) : waarde);
      }
    });

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(new Date().toISOString());
      params.push(req.params.id);
      db.prepare(`UPDATE accounting_relations SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json({ message: 'Relatie bijgewerkt.' });
  }),
);

router.delete(
  '/relations/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const result = db
      .prepare('DELETE FROM accounting_relations WHERE id = ? AND association_id = ?')
      .run(req.params.id, associationId);
    if (result.changes === 0) throw new ApiError(404, 'Relatie niet gevonden.');

    res.json({ message: 'Relatie verwijderd.' });
  }),
);

export default router;
