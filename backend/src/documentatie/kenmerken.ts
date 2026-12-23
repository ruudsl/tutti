/**
 * Wat een stuk middleware van een verzoek eist, leesbaar voor de
 * API-documentatie.
 *
 * `requireRole('admin')` is van buiten een gewone functie. Door het kenmerk
 * eraan te hangen op de plek waar de eis ontstaat, kan de documentatie niet
 * achterlopen op de code.
 */

import type { ZodType } from 'zod';

export interface Kenmerk {
  aangemeld?: boolean;
  rollen?: string[];
  /** Deze rol of hoger. */
  minimaleRol?: string;
  superbeheerder?: boolean;
  module?: string;
  schema?: { doel: 'body' | 'query' | 'params'; zod: ZodType };
}

const KENMERK = Symbol('kenmerk');

export function metKenmerk<T extends object>(middleware: T, kenmerk: Kenmerk): T {
  return Object.assign(middleware, { [KENMERK]: kenmerk });
}

export function kenmerkVan(middleware: unknown): Kenmerk | undefined {
  return (middleware as { [KENMERK]?: Kenmerk } | undefined)?.[KENMERK];
}
