import { formatDocumentDate } from "../hrAdminDates";

export const matrixTitle = "PMS Training and Compliance Matrix";
export const matrixLogoUrl = `${import.meta.env.BASE_URL}porto-marine-logo.svg`;
export const matrixSampleLabel = "Sample personnel and compliance records";

export function matrixFileName(sample: boolean, extension: "pdf" | "xlsx") {
  return `${matrixTitle}${sample ? " - SAMPLE" : ""}.${extension}`;
}

export function matrixGenerationLabel(generatedAt: Date) {
  return `Generated on ${formatDocumentDate(generatedAt.toISOString())}`;
}

export async function loadMatrixLogo() {
  const image = new Image();
  image.src = matrixLogoUrl;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = Math.round(canvas.width * image.naturalHeight / image.naturalWidth);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not render the PMS logo.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
