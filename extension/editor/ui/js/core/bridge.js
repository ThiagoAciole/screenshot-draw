/**
 * Webview side of the bridge. Outgoing messages use the `app` script handler.
 * Incoming replies arrive through window.screenshotDrawReceive(message).
 */
const REQUEST_TIMEOUT_MS = 30_000;

export function createBridge() {
  const listeners = new Map(); // reply type -> Set<fn>

  window.screenshotDrawReceive = (message) => {
    if (!message || typeof message.type !== "string") return;
    const set = listeners.get(message.type);
    if (!set) return;
    for (const listener of [...set]) listener(message);
  };

  function post(action, data = {}) {
    const handler = window.webkit?.messageHandlers?.app;
    if (!handler) {
      console.warn(`[Screenshot Draw] No native bridge for "${action}"`);
      return false;
    }
    handler.postMessage(JSON.stringify({ action, data }));
    return true;
  }

  function on(type, listener) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(listener);
    return () => listeners.get(type)?.delete(listener);
  }

  /** Sends an action and resolves with the next reply of `replyType`. */
  function request(action, data, replyType, timeoutMs = REQUEST_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      let off = () => {};
      const timer = setTimeout(() => {
        off();
        reject(new Error("O editor não respondeu a tempo."));
      }, timeoutMs);
      off = on(replyType, (message) => {
        clearTimeout(timer);
        off();
        resolve(message);
      });
      if (!post(action, data)) {
        clearTimeout(timer);
        off();
        reject(new Error("A ponte nativa não está disponível."));
      }
    });
  }

  return { post, on, request };
}
