/** Short feedback line at the bottom of the window. Errors stay until the next message. */
export function createToast(element) {
  let timer = 0;

  return function showToast(message, { type = "info", timeout = 2400 } = {}) {
    clearTimeout(timer);
    element.textContent = message;
    element.dataset.type = type;
    element.hidden = false;
    if (timeout > 0) {
      timer = setTimeout(() => {
        element.hidden = true;
      }, timeout);
    }
  };
}
