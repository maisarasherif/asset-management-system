import { jsPDF } from "jspdf";
import { autoTable, type Cell } from "jspdf-autotable";
import { loadMatrixLogo, matrixFileName, matrixGenerationLabel, matrixTitle } from "./matrixBranding";
import {
  displayMatrixCell, matrixDisplaySubcolumns, matrixExpiryReference, matrixExpiryStyle, matrixHeaderRows,
  type TrainingMatrix,
} from "./trainingMatrixData";
import { rasterizeUnsupportedPdfText } from "./pdfCellText";

export async function downloadTrainingMatrixPdf(matrix: TrainingMatrix, generatedAt: Date) {
  const logo = await loadMatrixLogo();
  const margin = 13;
  const preferredWidths = matrix.headers.flatMap(({ subcolumns }, index) =>
    subcolumns ? subcolumns.map((label) => label === "Expiry" ? 29 : 33) : [index === 0 ? 45 : 39]
  );
  const preferredWidth = preferredWidths.reduce((sum, width) => sum + width, 0);
  const format = preferredWidth + 2 * margin + 1 > 297 ? "a3" : "a4";
  const pdf = new jsPDF({ orientation: "landscape", format, unit: "mm", compress: true });
  const right = pdf.internal.pageSize.getWidth() - margin;
  const footer = pdf.internal.pageSize.getHeight() - 9;
  const logoWidth = 53;
  const titleX = margin + logoWidth + 8;
  const availableWidth = right - margin - 1;
  const widthScale = availableWidth / preferredWidth;
  const textScale = Math.min(1, widthScale);
  const widths = preferredWidths.map((width) => width * widthScale);
  const renderedText = new WeakMap<Cell, NonNullable<ReturnType<typeof rasterizeUnsupportedPdfText>>>();
  const padding = 3 * textScale;
  const today = matrixExpiryReference(generatedAt);
  pdf.setProperties({ title: matrixTitle, subject: matrixTitle });
  pdf.setCreationDate(generatedAt);

  autoTable(pdf, {
    head: matrixHeaderRows(matrix, matrixDisplaySubcolumns).map((row) =>
      row.map(({ label, colSpan, rowSpan }) => ({ content: label, colSpan, rowSpan }))
    ),
    body: matrix.rows.map(({ cells }) => cells.map((cell) => {
      const content = displayMatrixCell(cell);
      const expiry = matrixExpiryStyle(cell, today);
      return expiry ? { content, styles: { fillColor: expiry.backgroundColor, textColor: expiry.color } } : content;
    })),
    margin: { top: 37, left: margin, right: margin, bottom: 18 },
    theme: "grid",
    rowPageBreak: "avoid",
    showHead: "everyPage",
    horizontalPageBreak: false,
    tableWidth: availableWidth,
    columnStyles: Object.fromEntries(widths.map((cellWidth, index) => [index, { cellWidth }])),
    styles: {
      fontSize: 10 * textScale,
      cellPadding: padding,
      lineColor: "#d5dbe4",
      lineWidth: 0.2 * textScale,
      textColor: "#172b43",
      valign: "middle",
      overflow: "linebreak",
    },
    headStyles: { fillColor: "#173958", textColor: "#ffffff", halign: "center" },
    alternateRowStyles: { fillColor: "#f3f6fa" },
    didParseCell: ({ cell, column, section }) => {
      if (section === "body" && column.index === 0) cell.styles.fontStyle = "bold";
      const text = cell.text.join(" ").normalize("NFC");
      const cellWidth = widths.slice(column.index, column.index + cell.colSpan).reduce((sum, width) => sum + width, 0);
      const rendered = rasterizeUnsupportedPdfText(
        text,
        cellWidth - 2 * padding,
        cell.styles.fontSize,
        cell.styles.fontStyle === "bold",
        section === "head" ? "#ffffff" : "#172b43",
        section === "head" ? "center" : "left",
      );
      if (rendered) {
        renderedText.set(cell, rendered);
        cell.text = [];
        cell.styles.minCellHeight = rendered.height + 2 * padding;
      } else {
        cell.text = [text];
      }
    },
    didDrawCell: ({ cell }) => {
      const rendered = renderedText.get(cell);
      if (rendered) {
        pdf.addImage(rendered.canvas, "PNG", cell.x + padding, cell.y + (cell.height - rendered.height) / 2,
          rendered.width, rendered.height);
      }
    },
    willDrawPage: () => {
      pdf.addImage(logo, "PNG", margin, 13, logoWidth, logoWidth * logo.height / logo.width, "pms-logo");
      pdf.setFont("helvetica", "bold").setFontSize(19).setTextColor("#0f2941");
      pdf.text(matrixTitle, titleX, 21);
      pdf.setDrawColor("#d5dbe4").line(margin, 31, right, 31);
    },
    didDrawPage: ({ pageNumber }) => {
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor("#516277");
      pdf.text(matrixGenerationLabel(generatedAt), margin, footer);
      pdf.text(`Page ${pageNumber}`, right, footer, { align: "right" });
    },
  });

  await pdf.save(matrixFileName("pdf"), { returnPromise: true });
}
