/**
 * Confirmation dialog built on the native <dialog> element (modal, focus-trapped, Escape closes).
 * Resolves to "ok", "alt" (the optional third choice) or "cancel". It runs inside the page,
 * so the answer never depends on a native (GTK) dialog.
 */
export function confirmDialog({ title, text, confirmLabel = "Confirmar", altLabel = null, destructive = false }) {
  const dialog = document.getElementById("confirm-dialog");
  const titleEl = document.getElementById("confirm-title");
  const textEl = document.getElementById("confirm-text");
  const okButton = document.getElementById("confirm-ok");
  const altButton = document.getElementById("confirm-alt");
  titleEl.textContent = title;
  textEl.textContent = text;
  okButton.textContent = confirmLabel;
  okButton.className = `sd-btn ${destructive ? "sd-btn--destructive" : "sd-btn--primary"}`;
  altButton.hidden = altLabel === null;
  if (altLabel !== null) altButton.textContent = altLabel;

  return new Promise((resolve) => {
    const onClose = () => {
      dialog.removeEventListener("close", onClose);
      const value = dialog.returnValue;
      resolve(value === "ok" || value === "alt" ? value : "cancel");
    };
    dialog.addEventListener("close", onClose);
    dialog.showModal();
    document.getElementById("confirm-cancel").focus();
  });
}
