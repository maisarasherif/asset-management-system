import { jsPDF } from "jspdf";
import { autoTable, type Cell } from "jspdf-autotable";
import { loadMatrixLogo, matrixFileName, matrixGenerationLabel, matrixSampleLabel, matrixTitle } from "./matrixBranding";
import { displayMatrixCell, type TrainingMatrix } from "./trainingMatrixData";
import { rasterizeUnsupportedPdfText } from "./pdfCellText";

export async function downloadTrainingMatrixPdf(matrix: TrainingMatrix, generatedAt: Date, sample = false) {
  const logo = await loadMatrixLogo();
  const pdf = new jsPDF({ orientation: "landscape", format: "a4", unit: "mm", compress: true });
  const margin = 13;
  const right = pdf.internal.pageSize.getWidth() - margin;
  const footer = pdf.internal.pageSize.getHeight() - 9;
  const logoWidth = 53;
  const titleX = margin + logoWidth + 8;
  const recordCount = matrix.columns.length - matrix.identityColumnCount;
  const availableWidth = right - margin - 1;
  const identityWidths = [45, 47, 38].slice(0, matrix.identityColumnCount);
  const identityWidth = identityWidths.reduce((sum, width) => sum + width, 0);
  const recordWidth = Math.max(35, (availableWidth - identityWidth) / Math.max(recordCount, 1));
  const renderedText = new WeakMap<Cell, NonNullable<ReturnType<typeof rasterizeUnsupportedPdfText>>>();
  const padding = 3;
  pdf.setProperties({ title: matrixTitle, subject: sample ? matrixSampleLabel : matrixTitle });
  pdf.setCreationDate(generatedAt);

  autoTable(pdf, {
    head: [matrix.columns],
    body: matrix.rows.map(({ cells }) => cells.map(displayMatrixCell)),
    margin: { top: 37, left: margin, right: margin, bottom: 18 },
    theme: "grid",
    rowPageBreak: "avoid",
    showHead: "everyPage",
    horizontalPageBreak: true,
    horizontalPageBreakRepeat: identityWidths.map((_, index) => index),
    styles: {
      fontSize: 10,
      cellPadding: padding,
      lineColor: "#d5dbe4",
      lineWidth: 0.2,
      textColor: "#172b43",
      valign: "middle",
    },
    headStyles: { fillColor: "#173958", textColor: "#ffffff" },
    alternateRowStyles: { fillColor: "#f3f6fa" },
    didParseCell: ({ cell, column, section }) => {
      cell.styles.cellWidth = recordCount
        ? (identityWidths[column.index] ?? recordWidth)
        : availableWidth / matrix.identityColumnCount;
      if (section === "body" && column.index === 0) cell.styles.fontStyle = "bold";
      const text = cell.text.join(" ").normalize("NFC");
      const rendered = rasterizeUnsupportedPdfText(
        text,
        cell.styles.cellWidth - 2 * padding,
        cell.styles.fontSize,
        cell.styles.fontStyle === "bold",
        section === "head" ? "#ffffff" : "#172b43",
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
      pdf.text(matrixTitle, titleX, sample ? 19 : 21);
      if (sample) {
        pdf.setFont("helvetica", "normal").setFontSize(10).setTextColor("#516277");
        pdf.text(matrixSampleLabel, titleX, 26);
      }
      pdf.setDrawColor("#d5dbe4").line(margin, 31, right, 31);
    },
    didDrawPage: ({ pageNumber }) => {
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor("#516277");
      pdf.text(matrixGenerationLabel(generatedAt), margin, footer);
      pdf.text(`Page ${pageNumber}`, right, footer, { align: "right" });
    },
  });

  await pdf.save(matrixFileName(sample, "pdf"), { returnPromise: true });
}
