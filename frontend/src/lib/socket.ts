import { io, type Socket } from "socket.io-client";
import { readStoredAccessToken } from "./auth";
import { resolveSocketTransports, resolveSocketUrl, shouldAddTrailingSlash } from "./socket-config";

export { shouldAddTrailingSlash };

/**
 * URL kết nối Socket.IO cho namespace `/chat`.
 *
 * Socket.IO luôn mở Engine.IO ở `/socket.io` trên host của URL này; phần `/chat`
 * chỉ là namespace. Xem `socket-config.ts` để biết thứ tự ưu tiên của URL.
 */
export function resolveChatSocketUrl(): string {
  return resolveSocketUrl("/chat");
}

const chatSocketUrl = resolveChatSocketUrl();

let socket: Socket | null = null;
let currentToken: string | null = null;

/**
 * Token dùng cho handshake: ưu tiên token mới nhất trong storage, fallback
 * token truyền vào lúc tạo socket.
 *
 * Đọc lại mỗi lần connect (không cache) để khi token được làm mới/đăng nhập
 * lại, các lần reconnect tự động dùng token mới thay vì mãi gửi token cũ —
 * đây là nguyên nhân staff bị kẹt "Đang kết nối..." phải F5.
 */
function resolveAuthToken(accessToken: string): string {
  return `Bearer ${readStoredAccessToken() ?? accessToken}`;
}

function buildAuthCallback(
  accessToken: string,
): (cb: (data: object) => void) => void {
  return (cb) => {
    cb({ token: resolveAuthToken(accessToken) });
  };
}

export function createChatSocket(accessToken: string) {
  const token = resolveAuthToken(accessToken);
  const auth = buildAuthCallback(accessToken);

  if (socket) {
    // Luôn cập nhật callback để lần reconnect kế tiếp đọc token mới nhất.
    socket.auth = auth;

    if (socket.connected) {
      if (currentToken !== token) {
        currentToken = token;
        socket.disconnect().connect();
      }
    } else {
      currentToken = token;
      socket.connect();
    }
    return socket;
  }

  currentToken = token;
  socket = io(chatSocketUrl, {
    auth,
    // Đi qua rewrite của Vercel chỉ HTTP polling được proxy, WebSocket Upgrade
    // bị chặn. `resolveSocketTransports` chọn `["polling"]` khi cùng origin (qua
    // rewrite) và `["polling","websocket"]` khi nối thẳng backend.
    transports: resolveSocketTransports(chatSocketUrl),
    // Phải là `true` khi nối trực tiếp backend (localhost:4000 cần `/socket.io/`)
    // và `false` khi đi qua rewrite Vercel (Next.js 308 bỏ "/" làm mất header
    // Upgrade). `shouldAddTrailingSlash` tự chọn theo origin đích.
    addTrailingSlash: shouldAddTrailingSlash(chatSocketUrl),
    reconnectionDelayMax: 30000,
    timeout: 30000,
  });

  return socket;
}

export function getChatSocket() {
  return socket;
}

export function disconnectChatSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket.io.reconnection(false);
  socket = null;
  currentToken = null;
}
