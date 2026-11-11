/** Short status messages. Success and error states come from real native replies, never from timers alone. */
export function createNotifier(element) {
  let timer = 0;

  function hide() {
    clearTimeout(timer);
    element.hidden = true;
    element.textContent = "";
  }

  return {
    show(message, { type = "info", timeout = 4000 } = {}) {
      clearTimeout(timer);
      element.className = `sd-toast${type === "success" ? " sd-toast--success" : ""}${type === "error" ? " sd-toast--error" : ""}`;
      element.textContent = message;
      element.hidden = false;
      if (timeout > 0) timer = setTimeout(hide, timeout);
    },
    hide,
  };
}
