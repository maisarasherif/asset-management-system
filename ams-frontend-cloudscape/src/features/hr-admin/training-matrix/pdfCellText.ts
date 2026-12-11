const cssPixelsPerMillimetre = 96 / 25.4;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const helveticaCharacters = /^[\x20-\x7e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/u;

export function rasterizeUnsupportedPdfText(
  text: string, width: number, fontSize: number, bold: boolean, color: string, align: "left" | "center",
) {
  if (helveticaCharacters.test(text)) return null;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not render matrix text.");
  const font = `${bold ? "bold " : ""}${fontSize}pt Arial, sans-serif`;
  const widthPx = Math.max(1, Math.floor(width * cssPixelsPerMillimetre));
  context.font = font;

  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u)) {
    const combined = line ? `${line} ${word}` : word;
    if (context.measureText(combined).width <= widthPx) {
      line = combined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const { segment } of graphemes.segment(word)) {
      if (line && context.measureText(line + segment).width > widthPx) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
  }
  if (line) lines.push(line);

  const lineHeight = Math.ceil(fontSize * 96 / 72 * 1.4);
  canvas.width = widthPx * 2;
  canvas.height = Math.max(lines.length, 1) * lineHeight * 2;
  context.scale(2, 2);
  context.font = font;
  context.fillStyle = color;
  context.textAlign = align;
  context.textBaseline = "middle";
  const firstLetter = text.match(/\p{L}/u)?.[0] ?? "";
  context.direction = /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(firstLetter) ? "rtl" : "ltr";
  const x = align === "center" ? widthPx / 2 : 0;
  lines.forEach((value, index) => context.fillText(value, x, (index + 0.5) * lineHeight, widthPx));

  return { canvas, width, height: canvas.height / 2 / cssPixelsPerMillimetre };
}
