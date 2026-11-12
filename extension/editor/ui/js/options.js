/** Colours in the palette, five per row. Sizes are in image pixels, so exports keep the same proportions. */
export const PALETTE = Object.freeze([
  { name: "Amarelo", hex: "#f6d32d" },
  { name: "Laranja", hex: "#ff7800" },
  { name: "Vermelho", hex: "#e01b24" },
  { name: "Roxo", hex: "#c061cb" },
  { name: "Preto", hex: "#241f31" },
  { name: "Ciano", hex: "#33c7de" },
  { name: "Verde", hex: "#2ec27e" },
  { name: "Azul", hex: "#3584e4" },
  { name: "Coral", hex: "#f66151" },
  { name: "Cinza claro", hex: "#deddda" },
  { name: "Branco", hex: "#ffffff" },
  { name: "Cinza", hex: "#9a9996" },
  { name: "Cinza escuro", hex: "#5e5c64" },
  { name: "Azul claro", hex: "#99c1f1" },
  { name: "Verde claro", hex: "#8ff0a4" },
]);

export const DEFAULT_COLOR = "#e01b24";

/** Stroke width range in image pixels, for the slider. */
export const STROKE_MIN = 2;
export const STROKE_MAX = 24;
export const DEFAULT_STROKE = 6;

/** Text follows the stroke slider, so one control sets the size of everything new. */
export const textSizeFor = (strokePx) => Math.max(18, strokePx * 6);

/** Hide modes: pixelate keeps the shape of the content, solid removes it entirely. */
export const HIDE_MODES = Object.freeze([
  { id: "pixel", label: "Pixelar" },
  { id: "solid", label: "Preto" },
]);

export const DEFAULT_OPTIONS = Object.freeze({
  color: DEFAULT_COLOR,
  size: DEFAULT_STROKE,
  hideMode: "pixel",
});
