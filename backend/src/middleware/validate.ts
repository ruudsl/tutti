import { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodType } from 'zod';
import { metKenmerk } from '../documentatie/kenmerken';

type ValidationTarget = 'body' | 'query' | 'params';

/**
 * Generic Zod validation middleware.
 *
 * Validates req[target] against the given schema. On failure the ZodError is
 * passed to the central error handler (errorHandler.ts), which returns a 400
 * with validation details. On success the parsed (and possibly transformed /
 * defaulted) data replaces the original input, so route handlers can rely on
 * a validated req.body / req.query / req.params.
 *
 * Usage:
 *   router.post('/', authenticateToken, validate(createEventSchema), handler);
 *   router.get('/', validate(listQuerySchema, 'query'), handler);
 */
export function validate(schema: ZodType, target: ValidationTarget = 'body'): RequestHandler {
  const controle = (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(target === 'body' ? (req.body ?? {}) : req[target]);

    if (!result.success) {
      // Handled centrally by errorHandler.ts (ZodError -> 400 + details)
      next(result.error);
      return;
    }

    if (target === 'body') {
      req.body = result.data;
    } else {
      // Express 5 leest req.query bij elke aanroep opnieuw uit het adres. Wat je
      // in dat object zet is de volgende keer weg, dus krijgt het verzoek hier
      // een eigen waarde.
      Object.defineProperty(req, target, {
        value: { ...req[target], ...(result.data as object) },
        writable: true,
        configurable: true,
        enumerable: true,
      });
    }

    next();
  };
  return metKenmerk(controle, { schema: { doel: target, zod: schema } });
}

export default validate;
