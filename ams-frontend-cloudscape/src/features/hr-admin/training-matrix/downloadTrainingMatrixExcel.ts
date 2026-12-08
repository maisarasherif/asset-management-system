import writeExcelFile, { type Row } from "write-excel-file/browser";
import { insertElementMarkupAccordingToOrderOfSiblings } from "write-excel-file/utility";
import { loadMatrixLogo, matrixFileName, matrixGenerationLabel, matrixSampleLabel, matrixTitle } from "./matrixBranding";
import type { TrainingMatrix } from "./trainingMatrixData";

export async function downloadTrainingMatrixExcel(matrix: TrainingMatrix, generatedAt: Date, sample = false) {
  const logo = await loadMatrixLogo();
  const logoPng = await new Promise<Blob>((resolve, reject) => {
    logo.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not export the PMS logo."));
    });
  });
  const { columns, rows } = matrix;
  const generation = matrixGenerationLabel(generatedAt);
  const shortMatrix = columns.length < 3;
  const title = { value: matrixTitle, fontWeight: "bold", fontSize: 16, alignVertical: "center" } as const;
  const branding: Row[] = shortMatrix
    ? [
      [{ value: "", height: 40 }],
      [{ ...title, columnSpan: columns.length, height: 24 }],
    ]
    : [[null, { ...title, columnSpan: columns.length - 1, height: 40 }]];
  const sampleNotice: Row[] = sample
    ? [[{ value: matrixSampleLabel, columnSpan: columns.length, height: 18, textColor: "#516277" }]]
    : [];
  const data: Row[] = [
    ...branding,
    ...sampleNotice,
    columns.map((value) => ({
      value,
      fontWeight: "bold",
      backgroundColor: "#e9eff5",
      wrap: true,
      height: 24,
      alignVertical: "center",
    })),
    ...rows.map(({ cells }): Row => cells.map((value) => (
      value instanceof Date ? { value, type: Date, format: "dd mmm yyyy" } : { value, type: String }
    ))),
    [],
    [{ value: generation, columnSpan: columns.length, height: 18, textColor: "#516277" }],
  ];

  await writeExcelFile(data, {
    sheet: "PMS Training & Compliance",
    columns: columns.map((column, index) => ({
      width: shortMatrix && index === 0 ? 55 : index < matrix.identityColumnCount ? 28 : Math.max(20, column.length + 3),
    })),
    stickyRowsCount: branding.length + sampleNotice.length + 1,
    stickyColumnsCount: matrix.identityColumnCount,
    orientation: "landscape",
    images: [{
      content: logoPng,
      contentType: "image/png",
      width: 170,
      height: 170 * logo.height / logo.width,
      dpi: 96,
      anchor: { row: 1, column: 1 },
      offsetX: 8,
      offsetY: 7,
      title: "Porto Marine Services",
    }],
  }, {
    features: [{
      files: {
        transform: {
          "xl/worksheets/sheet{id}.xml": {
            transform: (xml) => insertElementMarkupAccordingToOrderOfSiblings(
              xml,
              "xl/worksheets/sheet{id}.xml",
              "worksheet",
              `<headerFooter><oddFooter>&amp;L${generation}</oddFooter></headerFooter>`,
            ),
          },
        },
      },
    }],
  }).toFile(matrixFileName(sample, "xlsx"));
}
