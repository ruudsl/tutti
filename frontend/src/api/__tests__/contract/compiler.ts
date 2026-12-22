/**
 * De TypeScript-compiler, rechtstreeks geladen.
 *
 * Via een gewone import zet Vitest een tussenlaag (Proxy) om het pakket, en die
 * kost bij elke `tsc.isIdentifier(...)` tijd. Deze test doet er miljoenen: zo
 * is hij twee keer zo snel klaar.
 */

import { createRequire } from 'node:module';
import type ts from 'typescript';

export const tsc: typeof ts = createRequire(import.meta.url)('typescript');
