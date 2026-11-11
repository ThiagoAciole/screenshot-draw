/** Panel with the text recognized by OCR. The text is editable before it is copied. */
export function createOcrPanel({ onCopy }) {
  const panel = document.getElementById("ocr-panel");
  const textarea = document.getElementById("ocr-text");
  const title = document.getElementById("ocr-title");
  const copyButton = document.getElementById("ocr-copy");
  const closeButton = document.getElementById("ocr-close");

  closeButton.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>';
  closeButton.addEventListener("click", () => hide());
  copyButton.addEventListener("click", () => onCopy(textarea.value));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) hide();
  });

  function hide() {
    panel.hidden = true;
  }

  return {
    show(text, language) {
      title.textContent = language ? `Texto reconhecido (${language})` : "Texto reconhecido";
      textarea.value = text;
      panel.hidden = false;
      textarea.focus();
    },
    hide,
  };
}
