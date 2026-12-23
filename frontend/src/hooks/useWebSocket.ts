import { useEffect, useRef, useCallback, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';

interface WebSocketState {
  isConnected: boolean;
  lastMessage: unknown;
}

interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  content: string;
  orchestraId: string | null;
  timestamp: string;
}

interface TypingIndicator {
  userId: string;
  isTyping: boolean;
}

interface SeatingUpdate {
  concertId: string;
  seatId: string;
  userId: string | null;
  updatedBy: string;
  timestamp: string;
}

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: unknown;
}

type EventCallback<T> = (data: T) => void;

/**
 * Waar de websocket heen moet.
 *
 * Een volledige API-URL (Render achter Vercel) wijst ook de server aan. Een
 * relatieve (`/api`, de Docker-opstelling) of lege (ontwikkelen) betekent: de
 * server waar de pagina vandaan komt, en dan stuurt nginx, Traefik of de
 * Vite-proxy `/socket.io` door. Hier stond eerst een terugval op
 * `http://localhost:3001` - `'/api'.replace('/api', '')` is leeg en dus onwaar -
 * waardoor de browser via Docker met zijn eigen computer probeerde te verbinden.
 */
export function bepaalSocketUrl(wsUrl?: string, apiUrl?: string): string | undefined {
  if (wsUrl) return wsUrl;
  if (apiUrl && /^https?:\/\//.test(apiUrl)) return apiUrl.replace(/\/api\/?$/, '');
  return undefined;
}

const SOCKET_URL = bepaalSocketUrl(import.meta.env.VITE_WS_URL, import.meta.env.VITE_API_URL);

/**
 * @description Hook for real-time WebSocket communication with the server.
 * Manages connection lifecycle, authentication, and provides methods for
 * chat, seating updates, notifications, and presence tracking.
 *
 * @returns {Object} WebSocket state and methods
 * @returns {boolean} returns.isConnected - Whether WebSocket is connected
 * @returns {Object} returns.lastMessage - Most recent message received
 * @returns {Function} returns.connect - Manually connect to WebSocket
 * @returns {Function} returns.disconnect - Disconnect from WebSocket
 * @returns {Function} returns.emit - Send a custom event
 * @returns {Function} returns.subscribe - Subscribe to a custom event
 * @returns {Function} returns.sendChatMessage - Send a chat message
 * @returns {Function} returns.setTyping - Update typing indicator
 * @returns {Function} returns.onChatMessage - Subscribe to chat messages
 * @returns {Function} returns.onTyping - Subscribe to typing indicators
 * @returns {Function} returns.updateSeating - Update seating arrangement
 * @returns {Function} returns.onSeatingUpdate - Subscribe to seating changes
 * @returns {Function} returns.onNotification - Subscribe to notifications
 * @returns {Function} returns.updatePresence - Update user presence
 *
 * @example
 * ```tsx
 * function ChatRoom({ orchestraId }: { orchestraId: string }) {
 *   const { isConnected, sendChatMessage, onChatMessage, setTyping } = useWebSocket();
 *   const [messages, setMessages] = useState<ChatMessage[]>([]);
 *
 *   useEffect(() => {
 *     return onChatMessage((msg) => {
 *       setMessages((prev) => [...prev, msg]);
 *     });
 *   }, [onChatMessage]);
 *
 *   const handleSend = (text: string) => {
 *     sendChatMessage(text, orchestraId);
 *   };
 *
 *   return (
 *     <div>
 *       <ConnectionStatus connected={isConnected} />
 *       <MessageList messages={messages} />
 *       <ChatInput onSend={handleSend} onTyping={setTyping} />
 *     </div>
 *   );
 * }
 * ```
 */
export function useWebSocket() {
  const { user } = useAuth();
  const socketRef = useRef<Socket | null>(null);
  const [state, setState] = useState<WebSocketState>({
    isConnected: false,
    lastMessage: null,
  });

  const listenersRef = useRef<Map<string, Set<EventCallback<any>>>>(new Map());
  // Met een tijdelijk wachtwoord weigert de server de verbinding
  // (websocket/index.ts), en na zo'n weigering probeert socket.io het niet
  // opnieuw. Dus pas verbinden als het lid een eigen wachtwoord heeft; het
  // verse profiel na het wijzigen zet dit dan vanzelf op true.
  // Hetzelfde voor wie eerst tweestapsverificatie moet instellen.
  const isAuthenticated = user !== null && !user.mustChangePassword && !user.tweestapInstellenVerplicht;

  const connect = useCallback(() => {
    const token = localStorage.getItem('token');
    // Op `socketRef.current` bewaken, niet op `.connected`. Tussen io() en het
    // connect-antwoord van de server staat `connected` nog op false, en wie in
    // dat gat opnieuw verbindt kreeg een tweede socket die de eerste uit de ref
    // duwde. Die eerste werd daarna nooit meer afgesloten: hij bleef berichten
    // afleveren - dus elk bericht dubbel - en het opruimen kon hem niet meer
    // vinden. Opnieuw verbinden na disconnect() kan gewoon, want die zet de ref
    // terug op null; het herstellen van een weggevallen verbinding doet
    // socket.io zelf, via reconnection.
    if (!token || !isAuthenticated || socketRef.current) return;

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    socket.on('connect', () => {
      setState((prev) => ({ ...prev, isConnected: true }));
    });

    socket.on('disconnect', () => {
      setState((prev) => ({ ...prev, isConnected: false }));
    });

    socket.on('connect_error', (error) => {
      console.error('WebSocket connection error:', error.message);
    });

    // Set up event forwarding to registered listeners
    const events = [
      'chat:message',
      'chat:typing',
      'seating:updated',
      'notification:new',
      'presence:updated',
      'presence:offline',
    ];

    events.forEach((event) => {
      socket.on(event, (data: unknown) => {
        setState((prev) => ({ ...prev, lastMessage: { event, data } }));
        const callbacks = listenersRef.current.get(event);
        if (callbacks) {
          callbacks.forEach((cb) => cb(data));
        }
      });
    });

    socketRef.current = socket;
  }, [isAuthenticated]);

  const disconnect = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
      setState({ isConnected: false, lastMessage: null });
    }
  }, []);

  const subscribe = useCallback(<T>(event: string, callback: EventCallback<T>) => {
    if (!listenersRef.current.has(event)) {
      listenersRef.current.set(event, new Set());
    }
    listenersRef.current.get(event)!.add(callback);

    return () => {
      listenersRef.current.get(event)?.delete(callback);
    };
  }, []);

  const emit = useCallback((event: string, data: unknown) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit(event, data);
    }
  }, []);

  // Chat-specific methods
  const sendChatMessage = useCallback(
    (content: string, orchestraId?: string) => {
      emit('chat:message', { content, orchestraId });
    },
    [emit],
  );

  const setTyping = useCallback(
    (isTyping: boolean, orchestraId?: string) => {
      emit('chat:typing', { isTyping, orchestraId });
    },
    [emit],
  );

  const onChatMessage = useCallback(
    (callback: EventCallback<ChatMessage>) => {
      return subscribe('chat:message', callback);
    },
    [subscribe],
  );

  const onTyping = useCallback(
    (callback: EventCallback<TypingIndicator>) => {
      return subscribe('chat:typing', callback);
    },
    [subscribe],
  );

  // Seating-specific methods
  const updateSeating = useCallback(
    (concertId: string, seatId: string, userId: string | null) => {
      emit('seating:update', { concertId, seatId, userId });
    },
    [emit],
  );

  const onSeatingUpdate = useCallback(
    (callback: EventCallback<SeatingUpdate>) => {
      return subscribe('seating:updated', callback);
    },
    [subscribe],
  );

  // Notification methods
  const onNotification = useCallback(
    (callback: EventCallback<Notification>) => {
      return subscribe('notification:new', callback);
    },
    [subscribe],
  );

  // Presence methods
  const updatePresence = useCallback(
    (page: string) => {
      emit('presence:update', { page });
    },
    [emit],
  );

  useEffect(() => {
    if (isAuthenticated) {
      connect();
    } else {
      disconnect();
    }

    return () => {
      disconnect();
    };
  }, [isAuthenticated, connect, disconnect]);

  return {
    isConnected: state.isConnected,
    lastMessage: state.lastMessage,
    connect,
    disconnect,
    emit,
    subscribe,
    // Chat
    sendChatMessage,
    setTyping,
    onChatMessage,
    onTyping,
    // Seating
    updateSeating,
    onSeatingUpdate,
    // Notifications
    onNotification,
    // Presence
    updatePresence,
  };
}

export type { ChatMessage, TypingIndicator, SeatingUpdate, Notification };
