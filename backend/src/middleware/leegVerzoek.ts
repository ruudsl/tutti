import type { NextFunction, Request, Response } from 'express';

/**
 * Een verzoek zonder inhoud heeft een lege `req.body`, geen ontbrekende.
 *
 * Express 5 laat `req.body` op `undefined` staan als er niets is meegestuurd.
 * Een route die er een veld uit leest, zou dan omvallen met een 500 in plaats
 * van te zeggen welk veld ontbreekt. Hoort direct na de body-parsers.
 */
export function leegVerzoek(req: Request, _res: Response, next: NextFunction): void {
  req.body ??= {};
  next();
}
