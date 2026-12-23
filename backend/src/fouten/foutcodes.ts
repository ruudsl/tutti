import type { Request, Response, NextFunction } from 'express';
import { FOUTMELDINGEN } from './catalogus';

export interface Foutcode {
  code: string;
  /** Wat er op de plek van `{{naam}}` in de melding stond. */
  gegevens?: Record<string, string>;
}

const zonderPunt = (tekst: string) => tekst.trim().replace(/\.$/, '');

const VAST = new Map<string, string>();
const PATRONEN: { code: string; regex: RegExp; namen: string[] }[] = [];

for (const [code, melding] of Object.entries(FOUTMELDINGEN)) {
  const delen = melding.split(/\{\{(\w+)\}\}/);
  if (delen.length === 1) {
    VAST.set(melding, code);
    continue;
  }
  const bron = delen.map((deel, i) => (i % 2 ? '(.*)' : deel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
  PATRONEN.push({ code, regex: new RegExp(`^${bron}$`, 's'), namen: delen.filter((_, i) => i % 2) });
}

/** Zoekt de vaste code bij een melding, of `undefined` als hij niet in de catalogus staat. */
export function vindFoutcode(melding: unknown): Foutcode | undefined {
  if (typeof melding !== 'string') return undefined;
  const tekst = zonderPunt(melding);
  const vast = VAST.get(tekst);
  if (vast) return { code: vast };
  for (const { code, regex, namen } of PATRONEN) {
    const treffer = regex.exec(tekst);
    if (treffer) return { code, gegevens: Object.fromEntries(namen.map((naam, i) => [naam, treffer[i + 1]])) };
  }
  return undefined;
}

/**
 * Zet `code` (en zo nodig `gegevens`) bij elk foutantwoord met een `error`.
 *
 * Op één plek, omdat fouten op veel plekken ontstaan: `ApiError`, middleware
 * die zelf antwoordt, bestandscontroles. Een antwoord dat al een eigen code
 * heeft houdt die; staat die code ook in de catalogus, dan komen alleen de
 * gegevens erbij.
 */
export function foutcodes(_req: Request, res: Response, next: NextFunction): void {
  const origineel = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode < 400 || !body || typeof body !== 'object') return origineel(body);
    const antwoord = body as { error?: unknown; code?: unknown };
    const gevonden = vindFoutcode(antwoord.error);
    if (!gevonden || (antwoord.code && antwoord.code !== gevonden.code)) return origineel(body);
    return origineel({ ...antwoord, ...gevonden });
  };
  next();
}
