import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import config from '../config';
import db from '../database/connection';
import { beoordeelSessie, DecodedToken } from '../middleware/auth';
import logger from '../utils/logger';
import { bijSessieEinde, findSessionByTokenHash, hashToken } from '../utils/sessionStore';
import type { Rij } from '../database/rijen';

export interface AuthenticatedSocket extends Socket {
  userId?: string;
  associationId?: string;
  orchestraIds?: string[];
  /** Hash van het token waarmee is aangemeld: daaraan is de sessie te herkennen. */
  tokenHash?: string;
  /** Wanneer het token verloopt, in milliseconden; leeg bij een token zonder einde. */
  verlooptOp?: number;
}

let io: Server | null = null;
let meldAf: (() => void) | null = null;

/**
 * Laat een socket alleen binnen met hetzelfde soort token en onder dezelfde
 * voorwaarden als een gewoon API-verzoek.
 *
 * Dat was niet zo. De sleutel viel buiten productie terug op 'dev-secret' in
 * plaats van die uit config, dus lokaal zonder JWT_SECRET weigerde realtime
 * iedereen. Belangrijker: er werd geen sessie nagekeken. Na afmelden of een
 * wachtwoordwijziging bleef een token hier werken, zodat wie het had nog
 * chatberichten en meldingen binnenkreeg. Download- en gastbestel-tokens
 * zijn met dezelfde sleutel ondertekend en hebben geen sessie; die horen hier
 * evenmin.
 */
export function authenticeerSocket(socket: AuthenticatedSocket, next: (fout?: Error) => void): void {
  const token: unknown = socket.handshake.auth?.token || socket.handshake.headers.authorization?.replace('Bearer ', '');

  if (typeof token !== 'string' || !token) {
    return next(new Error('Authentication required'));
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret) as DecodedToken & { purpose?: unknown; type?: unknown };

    if (typeof decoded.id !== 'string' || decoded.purpose !== undefined || decoded.type !== undefined) {
      return next(new Error('Invalid token'));
    }

    const beoordeling = beoordeelSessie(token, decoded, {
      ip: socket.handshake.address,
      userAgent: socket.handshake.headers['user-agent'],
    });
    if (beoordeling.fout) {
      return next(new Error('Invalid token'));
    }
    // Net als bij de API (authenticateToken): wie eerst een eigen wachtwoord
    // moet kiezen, krijgt geen chat of meldingen.
    if (beoordeling.moetWachtwoordWijzigen) {
      return next(new Error('Password change required'));
    }
    // En evenmin wie eerst tweestapsverificatie moet instellen.
    if (beoordeling.moetTweestapInstellen) {
      return next(new Error('Two-step verification required'));
    }

    socket.userId = decoded.id;
    socket.associationId = decoded.associationId ?? undefined;
    socket.tokenHash = hashToken(token);
    socket.verlooptOp = decoded.exp === undefined ? undefined : decoded.exp * 1000;

    const orchestras = db
      .prepare(
        `SELECT uo.orchestra_id FROM user_orchestras uo
         JOIN orchestras o ON o.id = uo.orchestra_id
         WHERE uo.user_id = ? AND o.association_id = ?`,
      )
      .all(decoded.id, decoded.associationId) as { orchestra_id: string }[];
    socket.orchestraIds = orchestras.map((o) => o.orchestra_id);

    next();
  } catch (err) {
    logger.warn('WebSocket authentication failed', { error: (err as Error).message });
    next(new Error('Invalid token'));
  }
}

const chatberichtSchema = z.object({
  orchestraId: z.string().nullish(),
  content: z.string().trim().min(1).max(5000),
});
const typenSchema = z.object({ orchestraId: z.string().nullish(), isTyping: z.boolean() });
const aanwezigSchema = z.object({ page: z.string().max(500) });
const zitplaatsSchema = z.object({ concertId: z.string(), seatId: z.string(), userId: z.string().nullable() });

/**
 * De kamer waar een chatbericht heen mag: die van de eigen vereniging, of van
 * een orkest van die vereniging waar iemand in speelt. Anders null.
 *
 * Per bericht nagekeken en niet eenmalig bij het verbinden: een verbinding kan
 * uren openstaan, en het lidmaatschap kan intussen gewijzigd zijn.
 */
function chatkamer(socket: AuthenticatedSocket, orchestraId: string | null | undefined): string | null {
  if (!socket.userId || !socket.associationId) return null;
  if (!orchestraId) return `association:${socket.associationId}`;
  const speeltMee = db
    .prepare(
      `SELECT 1 FROM user_orchestras uo
       JOIN orchestras o ON o.id = uo.orchestra_id
       WHERE uo.user_id = ? AND o.id = ? AND o.association_id = ?`,
    )
    .get(socket.userId, orchestraId, socket.associationId);
  return speeltMee ? `orchestra:${orchestraId}` : null;
}

/** Dezelfde rollen als de routes in routes/seating.ts, en alleen voor een concert van de eigen vereniging. */
function magZitplaatsenWijzigen(socket: AuthenticatedSocket, concertId: string): boolean {
  if (!socket.userId || !socket.associationId) return false;
  return Boolean(
    db
      .prepare(
        `SELECT 1 FROM users u
         JOIN concerts c ON c.association_id = u.association_id
         WHERE u.id = ? AND u.deleted_at IS NULL AND u.role IN ('admin', 'conductor', 'music_committee')
           AND u.association_id = ? AND c.id = ?`,
      )
      .get(socket.userId, socket.associationId, concertId),
  );
}

/** De langste wachttijd die setTimeout aankan (ruim 24 dagen); daarboven gaat hij meteen af. */
const LANGSTE_WACHTTIJD_MS = 2 ** 31 - 1;

/**
 * Sluit de verbinding op het moment dat haar token verloopt.
 *
 * Een wekker per verbinding, geen achtergrondtaak: hij hoort bij een verbinding
 * die een herstart zelf ook niet overleeft, en gaat uit zodra die eerder sluit.
 */
function sluitBijVerlopen(socket: AuthenticatedSocket): void {
  const { verlooptOp } = socket;
  if (verlooptOp === undefined) return;

  let wekker: NodeJS.Timeout;
  const wacht = () => {
    const resterend = verlooptOp - Date.now();
    if (resterend <= 0) {
      socket.disconnect(true);
      return;
    }
    wekker = setTimeout(wacht, Math.min(resterend, LANGSTE_WACHTTIJD_MS));
    wekker.unref();
  };
  socket.on('disconnect', () => clearTimeout(wekker));
  wacht();
}

/** Zet een nieuwe verbinding in haar kamers en luistert naar wat ze stuurt. */
export function behandelVerbinding(server: Server, socket: AuthenticatedSocket): void {
  logger.info('WebSocket client connected', { userId: socket.userId });

  // Join user-specific room
  if (socket.userId) {
    void socket.join(`user:${socket.userId}`);
  }

  // Join association room
  if (socket.associationId) {
    void socket.join(`association:${socket.associationId}`);
  }

  // Join orchestra rooms
  if (socket.orchestraIds) {
    socket.orchestraIds.forEach((id) => socket.join(`orchestra:${id}`));
  }

  // Handle chat messages
  socket.on('chat:message', (gegevens: unknown) => {
    const bericht = chatberichtSchema.safeParse(gegevens);
    const kamer = bericht.success ? chatkamer(socket, bericht.data.orchestraId) : null;
    if (!bericht.success || !kamer) {
      socket.emit('error', { message: 'Failed to send message' });
      return;
    }

    try {
      const orchestraId = bericht.data.orchestraId || null;
      const user = db.prepare('SELECT first_name, last_name FROM users WHERE id = ?').get(socket.userId) as
        Pick<Rij<'users'>, 'first_name' | 'last_name'> | undefined;

      const message = {
        id: crypto.randomUUID(),
        userId: socket.userId,
        userName: user ? `${user.first_name} ${user.last_name}` : 'Unknown',
        content: bericht.data.content,
        orchestraId,
        timestamp: new Date().toISOString(),
      };

      db.prepare(
        `
          INSERT INTO chat_messages (id, association_id, orchestra_id, user_id, content, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `,
      ).run(message.id, socket.associationId, orchestraId, socket.userId, message.content, message.timestamp);

      server.to(kamer).emit('chat:message', message);
    } catch (err) {
      logger.error('Chat message error', { error: (err as Error).message });
      socket.emit('error', { message: 'Failed to send message' });
    }
  });

  // Handle typing indicators
  socket.on('chat:typing', (gegevens: unknown) => {
    const typen = typenSchema.safeParse(gegevens);
    const kamer = typen.success ? chatkamer(socket, typen.data.orchestraId) : null;
    if (!typen.success || !kamer) return;

    socket.to(kamer).emit('chat:typing', { userId: socket.userId, isTyping: typen.data.isTyping });
  });

  // Handle seating updates
  socket.on('seating:update', (gegevens: unknown) => {
    const wijziging = zitplaatsSchema.safeParse(gegevens);
    if (!wijziging.success || !magZitplaatsenWijzigen(socket, wijziging.data.concertId)) return;

    server.to(`association:${socket.associationId}`).emit('seating:updated', {
      ...wijziging.data,
      updatedBy: socket.userId,
      timestamp: new Date().toISOString(),
    });
  });

  // Handle presence updates
  socket.on('presence:update', (gegevens: unknown) => {
    const aanwezig = aanwezigSchema.safeParse(gegevens);
    if (!aanwezig.success || !socket.associationId) return;

    socket.to(`association:${socket.associationId}`).emit('presence:updated', {
      userId: socket.userId,
      page: aanwezig.data.page,
      timestamp: new Date().toISOString(),
    });
  });

  socket.on('disconnect', () => {
    logger.info('WebSocket client disconnected', { userId: socket.userId });

    if (socket.associationId) {
      server.to(`association:${socket.associationId}`).emit('presence:offline', {
        userId: socket.userId,
      });
    }
  });

  sluitBijVerlopen(socket);
}

/**
 * Sluit de verbindingen van een gebruiker waarvan de sessie is beëindigd.
 *
 * Het token wordt alleen bij het verbinden nagekeken. Zonder dit bleef een
 * verbinding die al openstond na uitloggen of een wachtwoordwijziging gewoon
 * berichten ontvangen. Andere apparaten houden hun eigen sessie en verbinding.
 */
function sluitBeeindigdeVerbindingen(server: Server, userId: string): void {
  // Eerst verzamelen: verbreken haalt de verbinding uit dezelfde lijst.
  const beeindigd = [...server.sockets.sockets.values()].filter((socket: AuthenticatedSocket) => {
    if (socket.userId !== userId) return false;
    const sessie = socket.tokenHash ? findSessionByTokenHash(socket.tokenHash) : undefined;
    return !sessie || sessie.revoked_at !== null;
  });
  beeindigd.forEach((socket) => socket.disconnect(true));
}

export function initWebSocket(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:5173',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  io.use(authenticeerSocket);

  const server = io;
  io.on('connection', (socket: AuthenticatedSocket) => behandelVerbinding(server, socket));

  meldAf?.();
  meldAf = bijSessieEinde((userId) => sluitBeeindigdeVerbindingen(server, userId));

  logger.info('WebSocket server initialized');
  return io;
}

export function getIO(): Server | null {
  return io;
}

// Helper functions for emitting events from other parts of the app
export function emitToUser(userId: string, event: string, data: any): void {
  io?.to(`user:${userId}`).emit(event, data);
}

export function emitToAssociation(associationId: string, event: string, data: any): void {
  io?.to(`association:${associationId}`).emit(event, data);
}

export function emitToOrchestra(orchestraId: string, event: string, data: any): void {
  io?.to(`orchestra:${orchestraId}`).emit(event, data);
}

export function emitNotification(
  userId: string,
  notification: {
    id: string;
    type: string;
    title: string;
    body: string;
    data?: any;
  },
): void {
  io?.to(`user:${userId}`).emit('notification:new', notification);
}
