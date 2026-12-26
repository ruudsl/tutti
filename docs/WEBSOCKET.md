# WebSocket Real-Time Features

This document describes the WebSocket implementation for real-time features in the Tutti application.

## Overview

The application uses Socket.IO for real-time bidirectional communication, enabling:

- Live chat messaging
- Typing indicators
- Real-time seating updates
- Push notifications
- User presence tracking

**Current use:** the server and the hook `useWebSocket` are in place, but no page uses them yet. Section chat works through the REST API (`useSectionChat.ts`) and the notification badge through polling. The examples below show how to use the connection.

## Server Setup

### Initialization

```typescript
// backend/src/websocket/index.ts
import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';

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

  // ... event handlers

  return io;
}
```

### Authentication Middleware

`authenticeerSocket` lets a connection in with the same kind of token and under the same conditions as an ordinary API request:

```typescript
export interface AuthenticatedSocket extends Socket {
  userId?: string;
  associationId?: string;
  orchestraIds?: string[];
  tokenHash?: string;
  verlooptOp?: number;
}

io.use(authenticeerSocket);
```

In order, it:

1. reads the token from `handshake.auth.token` or the `Authorization` header;
2. verifies it with `config.jwtSecret` and refuses tokens meant for something else, such as download tokens (`purpose` or `type` is set);
3. checks the session with `beoordeelSessie` from `middleware/auth.ts`, so a token no longer works after logging out or changing the password;
4. refuses a member who still has to choose a password or set up two-step verification;
5. puts `userId`, `associationId`, the user's `orchestraIds` (only orchestras of that association), `tokenHash` and `verlooptOp` (when the token expires) on the socket.

| Error message                    | Meaning                                       |
| -------------------------------- | --------------------------------------------- |
| `Authentication required`        | No token                                      |
| `Invalid token`                  | Invalid, expired, wrong kind or session ended |
| `Password change required`       | The member still has a temporary password     |
| `Two-step verification required` | Two-step verification has to be set up first  |

### Closing a Connection When Its Session Ends

The token is only checked when connecting. When a session ends or its token expires, the server therefore closes the connection that belongs to it: after logging out, signing out another device, changing or resetting a password, or deleting the account. Other devices of the same user keep their own session and connection. The client gets `disconnect` with the reason `io server disconnect` and does not reconnect by itself.

`utils/sessionStore.ts` takes care of this. End sessions with `trekSessieIn` (one session) or `revokeUserSessions` (all, or all but one). Code that removes rows from `user_sessions` in another way calls `meldSessieEinde(userId)` afterwards.

For a token that expires on its own, each connection has a timer that closes it at that moment.

### Room Management

Users are automatically joined to relevant rooms on connection:

```typescript
io.on('connection', (socket: AuthenticatedSocket) => {
  // Join user-specific room (for private notifications)
  if (socket.userId) {
    socket.join(`user:${socket.userId}`);
  }

  // Join association room (for organization-wide updates)
  if (socket.associationId) {
    socket.join(`association:${socket.associationId}`);
  }

  // Join orchestra rooms (for orchestra-specific chat)
  if (socket.orchestraIds) {
    socket.orchestraIds.forEach((id) => socket.join(`orchestra:${id}`));
  }
});
```

## Events

### Server-Emitted Events

| Event              | Room                                   | Payload           | Description             |
| ------------------ | -------------------------------------- | ----------------- | ----------------------- |
| `chat:message`     | `orchestra:{id}` or `association:{id}` | `ChatMessage`     | New chat message        |
| `chat:typing`      | `orchestra:{id}` or `association:{id}` | `TypingIndicator` | User typing status      |
| `seating:updated`  | `association:{id}`                     | `SeatingUpdate`   | Seat assignment change  |
| `notification:new` | `user:{id}`                            | `Notification`    | New notification        |
| `presence:updated` | `association:{id}`                     | `PresenceUpdate`  | User online/page update |
| `presence:offline` | `association:{id}`                     | `{ userId }`      | User disconnected       |
| `error`            | the sending socket only                | `{ message }`     | Error message           |

`chat:typing` and `presence:updated` go to the others in the room, not to the sender. `chat:message` is stored in the table `chat_messages`; a seating update is only passed on, so store the seating itself through the API.

### Client-Emitted Events

| Event             | Payload                         | Description                  |
| ----------------- | ------------------------------- | ---------------------------- |
| `chat:message`    | `{ content, orchestraId? }`     | Send chat message            |
| `chat:typing`     | `{ isTyping, orchestraId? }`    | Update typing indicator      |
| `seating:update`  | `{ concertId, seatId, userId }` | Update seat assignment       |
| `presence:update` | `{ page }`                      | Update current page/presence |

The server checks every event. Anything that does not match the payload is ignored.

- **Chat and typing:** without `orchestraId` it goes to the user's own association. With one, the user must play in that orchestra and it must belong to their association. Otherwise nothing is sent, and `chat:message` answers with `error`.
- **Seating:** only for `admin`, `conductor` and `music_committee`, the same roles as the API, and only for a concert of their own association.

## Event Payloads

### ChatMessage

```typescript
interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  content: string;
  orchestraId: string | null;
  timestamp: string;
}
```

### TypingIndicator

```typescript
interface TypingIndicator {
  userId: string;
  isTyping: boolean;
}
```

### SeatingUpdate

```typescript
interface SeatingUpdate {
  concertId: string;
  seatId: string;
  userId: string | null;
  updatedBy: string;
  timestamp: string;
}
```

### Notification

```typescript
interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: any;
}
```

## Client Integration

### useWebSocket Hook

```typescript
// frontend/src/hooks/useWebSocket.ts
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';

const SOCKET_URL = bepaalSocketUrl(import.meta.env.VITE_WS_URL, import.meta.env.VITE_API_URL);

export function useWebSocket() {
  const { user } = useAuth();
  const socketRef = useRef<Socket | null>(null);
  const [state, setState] = useState<WebSocketState>({
    isConnected: false,
    lastMessage: null,
  });

  // The server refuses members who still have one of these steps to take
  const isAuthenticated = user !== null && !user.mustChangePassword && !user.tweestapInstellenVerplicht;

  const connect = useCallback(() => {
    const token = localStorage.getItem('token');
    if (!token || !isAuthenticated || socketRef.current) return;

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    // Event handlers...
    socketRef.current = socket;
  }, [isAuthenticated]);

  // ... rest of hook
}
```

`bepaalSocketUrl` picks the server: `VITE_WS_URL` if it is set, otherwise the host of an absolute `VITE_API_URL`, otherwise the host the page came from. In that last case nginx, Traefik or the Vite proxy forwards `/socket.io`.

`subscribe` only delivers the events the hook passes on: `chat:message`, `chat:typing`, `seating:updated`, `notification:new`, `presence:updated` and `presence:offline`. For another event, add it to the hook first.

### Usage Examples

#### Chat Integration

```tsx
import { useWebSocket } from '../hooks/useWebSocket';

function ChatComponent({ orchestraId }: { orchestraId?: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<Set<string>>(new Set());
  const { isConnected, sendChatMessage, setTyping, onChatMessage, onTyping } = useWebSocket();

  useEffect(() => {
    // Subscribe to new messages
    const unsubMessage = onChatMessage((message) => {
      setMessages((prev) => [...prev, message]);
    });

    // Subscribe to typing indicators
    const unsubTyping = onTyping(({ userId, isTyping }) => {
      setTypingUsers((prev) => {
        const next = new Set(prev);
        if (isTyping) {
          next.add(userId);
        } else {
          next.delete(userId);
        }
        return next;
      });
    });

    return () => {
      unsubMessage();
      unsubTyping();
    };
  }, [onChatMessage, onTyping]);

  const handleSend = (content: string) => {
    sendChatMessage(content, orchestraId);
  };

  const handleTyping = (isTyping: boolean) => {
    setTyping(isTyping, orchestraId);
  };

  return (
    <div>
      <ConnectionStatus connected={isConnected} />
      <MessageList messages={messages} />
      {typingUsers.size > 0 && <TypingIndicator users={typingUsers} />}
      <MessageInput onSend={handleSend} onTyping={handleTyping} />
    </div>
  );
}
```

#### Seating Updates

```tsx
function SeatingChart({ concertId }: { concertId: string }) {
  const [seats, setSeats] = useState<Seat[]>([]);
  const { updateSeating, onSeatingUpdate } = useWebSocket();

  useEffect(() => {
    const unsubscribe = onSeatingUpdate((update) => {
      if (update.concertId === concertId) {
        setSeats((prev) => prev.map((seat) => (seat.id === update.seatId ? { ...seat, userId: update.userId } : seat)));
      }
    });

    return unsubscribe;
  }, [concertId, onSeatingUpdate]);

  const handleSeatAssign = (seatId: string, userId: string | null) => {
    updateSeating(concertId, seatId, userId);
  };

  return (
    <div className="seating-chart">
      {seats.map((seat) => (
        <SeatButton key={seat.id} seat={seat} onAssign={handleSeatAssign} />
      ))}
    </div>
  );
}
```

#### Real-time Notifications

```tsx
import { showSuccess } from '../utils/toast';

function NotificationListener() {
  const queryClient = useQueryClient();
  const { onNotification } = useWebSocket();

  useEffect(() => {
    return onNotification((notification) => {
      // Refresh the badge
      queryClient.invalidateQueries({ queryKey: ['unread-notification-count'] });

      showSuccess(notification.title);

      // Trigger browser notification if permitted
      if (Notification.permission === 'granted') {
        new Notification(notification.title, {
          body: notification.body,
          icon: '/icons/icon-192x192.svg',
        });
      }
    });
  }, [onNotification, queryClient]);

  return null; // This is a listener-only component
}
```

## Server-Side Emission

### Helper Functions

```typescript
// Emit to specific user
export function emitToUser(userId: string, event: string, data: any): void {
  io?.to(`user:${userId}`).emit(event, data);
}

// Emit to entire association
export function emitToAssociation(associationId: string, event: string, data: any): void {
  io?.to(`association:${associationId}`).emit(event, data);
}

// Emit to specific orchestra
export function emitToOrchestra(orchestraId: string, event: string, data: any): void {
  io?.to(`orchestra:${orchestraId}`).emit(event, data);
}

// Send notification to user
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
```

`getIO()` returns the server itself. No route calls these helpers yet.

### Usage in Route Handlers

```typescript
import { emitNotification, emitToAssociation } from '../websocket';

router.post(
  '/concerts/:id/attendance',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // ... create attendance record ...

    // Notify user
    emitNotification(userId, {
      id: crypto.randomUUID(),
      type: 'attendance_confirmed',
      title: 'Aanwezigheid bevestigd',
      body: `Je aanwezigheid voor ${concert.name} is bevestigd.`,
      data: { concertId: concert.id },
    });

    // Broadcast to association
    emitToAssociation(req.user!.associationId!, 'attendance:updated', {
      concertId: concert.id,
      userId,
      status: 'present',
    });

    res.json({ success: true });
  }),
);
```

## Reconnection Handling

The client automatically handles reconnection:

```typescript
const socket = io(SOCKET_URL, {
  reconnection: true,
  reconnectionAttempts: 5, // Try 5 times
  reconnectionDelay: 1000, // Start with 1s delay
  reconnectionDelayMax: 5000, // Max 5s delay
});

// Connection events
socket.on('connect', () => {
  setState((prev) => ({ ...prev, isConnected: true }));
});

socket.on('disconnect', () => {
  setState((prev) => ({ ...prev, isConnected: false }));
});

socket.on('connect_error', (error) => {
  console.error('WebSocket connection error:', error.message);
});
```

### Reconnection UI

```tsx
function ConnectionStatus({ connected }: { connected: boolean }) {
  if (connected) return null;

  return (
    <div className="connection-banner warning">
      <WarningIcon />
      <span>Verbinding verbroken. Proberen opnieuw te verbinden...</span>
    </div>
  );
}
```

## Security Considerations

1. **Authentication Required** - All WebSocket connections require a valid login token with a live session
2. **Room Assignment** - The server puts a socket in its rooms at connection time, based on the user's own association and orchestras; a client cannot join a room itself
3. **Tenant Isolation** - Events are sent to rooms, never to every connected socket
4. **Input Validation** - All incoming event data should be validated
5. **Rate Limiting** - Consider implementing rate limiting for chat messages

## Performance Considerations

1. **Ping/Pong** - Configured with 25s interval, 60s timeout to detect dead connections
2. **Room Usage** - Efficient broadcast using Socket.IO rooms
3. **Transports** - Prefers WebSocket, falls back to polling
4. **Number of Connections** - Every component that calls `useWebSocket` opens its own connection; call it once, high in the tree, and pass the result down

## Testing

### Manual Testing

1. Open two browser windows with different users
2. Send chat message - verify it appears in both windows
3. Disconnect network - verify reconnection works
4. Test typing indicators - verify they appear/disappear correctly

### Automated Testing

`backend/src/__tests__/websocket-aanmelden.test.ts` tests who may connect, by calling `authenticeerSocket` directly. `frontend/src/hooks/__tests__/useWebSocket.test.ts` tests the hook.

A test against a running server looks like this:

```typescript
import { io as ioClient, Socket } from 'socket.io-client';

describe('WebSocket', () => {
  let socket: Socket;

  beforeEach(async () => {
    socket = ioClient('http://localhost:3001', {
      auth: { token: testUserToken },
    });
    await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
  });

  afterEach(() => {
    socket.disconnect();
  });

  it('should receive chat messages', async () => {
    const received = new Promise((resolve) => socket.on('chat:message', resolve));

    socket.emit('chat:message', { content: 'Test message' });

    const message = await received;
    expect(message).toHaveProperty('id');
    expect(message).toHaveProperty('content', 'Test message');
  });
});
```

## Environment Variables

| Variable       | Description                     | Default                                                           |
| -------------- | ------------------------------- | ----------------------------------------------------------------- |
| `FRONTEND_URL` | Allowed CORS origin             | `http://localhost:5173`                                           |
| `JWT_SECRET`   | Secret for JWT verification     | Required in production                                            |
| `VITE_WS_URL`  | WebSocket server URL (frontend) | Host of an absolute `VITE_API_URL`, otherwise the page's own host |
