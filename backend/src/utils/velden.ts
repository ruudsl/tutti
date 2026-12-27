/**
 * Bouwstenen voor het schema van een verzoek.
 *
 * De meeste schema's bestaan uit dezelfde paar soorten velden. Hier staan ze
 * één keer, met een bovengrens en met de vormen die een formulier stuurt: een
 * leeg invoerveld is `''` en geen `undefined`, en een getal komt soms als
 * tekst binnen.
 *
 * Geef je een veld een eigen melding mee, dan is dat een tekst uit
 * `fouten/catalogus.ts`. De gebruiker krijgt die te zien in plaats van het
 * algemene "Validatiefout" (zie middleware/errorHandler.ts).
 */

import { z } from 'zod';
import { isHeleCenten, MAX_CENTEN } from './centen';

/** Hoeveel een lijst hooguit telt als het schema niets anders zegt. */
const MAX_LIJST = 5000;

/** Een formulier stuurt een getal soms als tekst, en een leeg veld als ''. */
const leesGetal = (waarde: unknown) => {
  if (waarde === '') return null;
  if (typeof waarde === 'string' && Number.isFinite(Number(waarde))) return Number(waarde);
  return waarde;
};

const leeg = (waarde: unknown) => waarde === undefined || waarde === null || waarde === '';

/** Het schema van een heel verzoek. Een ontbrekende body telt als een lege. */
export const verzoek = <T extends z.ZodRawShape>(velden: T) => z.preprocess((invoer) => invoer ?? {}, z.object(velden));

/** Tekst die mag ontbreken of leeg zijn. */
export const tekst = (max = 500) => z.string().max(max).nullish();

/** Tekst van onbeperkt formaat voor een mens, maar niet voor de server. */
export const langeTekst = () => tekst(20_000);

/** Een verwijzing naar een andere rij. Of die bestaat controleert de route. */
export const id = () => tekst(200);

/** Kenmerken die als tekst zijn opgeslagen maar er vaak uitzien als een getal, zoals een maatnummer. */
export const tekstOfGetal = (max = 200) => z.union([z.string().max(max), z.number()]).nullish();

/** Tekst die er moet zijn; alleen spaties telt niet. */
export const verplicht = (melding: string, max = 500) =>
  z
    .string({ error: melding })
    .max(max)
    .refine((waarde) => waarde.trim() !== '', { error: melding });

/** Een getal, ook als het formulier het als tekst stuurt. Een leeg veld wordt `null`. */
export const getal = () => z.preprocess(leesGetal, z.number().nullable()).optional();

/**
 * Een bedrag in euro. Meer dan twee cijfers achter de komma wordt geweigerd en
 * niet afgerond: duizend keer 0,125 is 125 euro, en duizend keer 0,13 is 130.
 */
export const bedrag = () =>
  z
    .number()
    .refine(isHeleCenten, { error: 'Een bedrag heeft hooguit twee cijfers achter de komma.' })
    .refine((waarde) => Math.abs(waarde) * 100 <= MAX_CENTEN, { error: 'Een bedrag is hooguit een miljard euro.' });

/** Een bedrag in euro, ook als het formulier het als tekst stuurt. Een leeg veld wordt `null`. */
export const bedragOfLeeg = () => z.preprocess(leesGetal, bedrag().nullable()).optional();

/** Een veld waarvan de vorm vrij is en dat mag ontbreken. Een kale `z.unknown()` is verplicht. */
export const vrij = () => z.unknown().optional();

/** Aan of uit. De database en oudere schermen gebruiken 0 en 1. */
export const vlag = () => z.union([z.boolean(), z.literal(0), z.literal(1)]).nullish();

/** Als `vlag`, voor een formulier met bestanden: daar is elk veld tekst. */
export const vlagInFormulier = () => z.union([z.boolean(), z.enum(['true', 'false', ''])]).nullish();

/** Eén waarde uit een vaste lijst. `meldingLeeg` geldt als het veld ontbreekt. */
export const keuze = <const T extends readonly [string, ...string[]]>(
  waarden: T,
  melding: string,
  meldingLeeg: string = melding,
) => z.enum(waarden, { error: (fout) => (leeg(fout.input) ? meldingLeeg : melding) });

/** Als `keuze`, maar het veld mag ontbreken of leeg zijn. */
export const keuzeOfLeeg = <const T extends readonly [string, ...string[]]>(waarden: T, melding: string) =>
  z.union([z.enum(waarden), z.literal('')], { error: melding }).nullish();

/** Een lijst die er moet zijn, maar leeg mag zijn. */
export const lijst = <T extends z.ZodType>(onderdeel: T, melding: string) =>
  z.array(onderdeel, { error: melding }).max(MAX_LIJST);

/** Een lijst met minstens één onderdeel. */
export const gevuldeLijst = <T extends z.ZodType>(
  onderdeel: T,
  melding: string,
  grens: { max: number; melding?: string } = { max: MAX_LIJST },
) => z.array(onderdeel, { error: melding }).min(1, melding).max(grens.max, grens.melding);
