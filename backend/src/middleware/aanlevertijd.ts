/**
 * Hoe lang iemand over het aanleveren van een verzoek mag doen.
 *
 * Node breekt elk verzoek af dat na vijf minuten niet binnen is. Dat houdt een
 * verbinding die expres traag stuurt buiten de deur, maar een reservekopie van
 * een gigabyte is over een gewone internetverbinding langer onderweg. Node kent
 * die grens alleen voor de hele server. Daarom staat hij daar ruim en houdt
 * deze middleware de vijf minuten in stand, behalve voor een route die er met
 * `ruimeAanlevertijd` om vraagt.
 */

import { Request, RequestHandler } from 'express';

export const GEWONE_AANLEVERTIJD_MS = 5 * 60 * 1000;
/** Voor `server.requestTimeout`: de bovengrens voor welke route dan ook. */
export const LANGSTE_AANLEVERTIJD_MS = 2 * 60 * 60 * 1000;

const klokken = new WeakMap<Request, NodeJS.Timeout>();

export function aanlevertijd(grensMs: number = GEWONE_AANLEVERTIJD_MS): RequestHandler {
  return (req, _res, next) => {
    // Zonder inhoud valt er niets aan te leveren.
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
      const klok = setTimeout(() => {
        if (!req.complete) req.socket.destroy();
      }, grensMs);
      klok.unref();
      klokken.set(req, klok);
      req.once('close', () => clearTimeout(klok));
    }
    next();
  };
}

/** Zet dit ná de controle op wie het is, zodat alleen die persoon de ruimte krijgt. */
export const ruimeAanlevertijd: RequestHandler = (req, _res, next) => {
  clearTimeout(klokken.get(req));
  next();
};
