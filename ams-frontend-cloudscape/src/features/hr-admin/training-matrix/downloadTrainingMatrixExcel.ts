import writeExcelFile, { type Row } from "write-excel-file/browser";
import { insertElementMarkupAccordingToOrderOfSiblings } from "write-excel-file/utility";
import { loadMatrixLogo, matrixFileName, matrixGenerationLabel, matrixSampleLabel, matrixTitle } from "./matrixBranding";
import { matrixHeaderRows, type TrainingMatrix } from "./trainingMatrixData";

export async function downloadTrainingMatrixExcel(matrix: TrainingMatrix, generatedAt: Date, sample = false) {
  const logo = await loadMatrixLogo();
  const logoPng = await new Promise<Blob>((resolve, reject) => {
    logo.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not export the PMS logo."));
    });
  });
  const { headers, rows } = matrix;
  const columns = headers.flatMap(({ label, subcolumns }) => subcolumns ?? [label]);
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
  const headerStyle = {
    fontWeight: "bold",
    backgroundColor: "#e9eff5",
    wrap: true,
    height: 24,
    alignVertical: "center",
  } as const;
  const headerRows: Row[] = matrixHeaderRows(matrix).map((row, index) => [
    ...(index > 0 ? headers.filter(({ subcolumns }) => !subcolumns).map(() => null) : []),
    ...row.flatMap(({ label, colSpan, rowSpan }) => [
      { ...headerStyle, value: label, columnSpan: colSpan, rowSpan },
      ...Array<null>(colSpan - 1).fill(null),
    ]),
  ]);
  const printHeaderStart = branding.length + sampleNotice.length + 1;
  const printHeaderEnd = printHeaderStart + headerRows.length - 1;
  const data: Row[] = [
    ...branding,
    ...sampleNotice,
    ...headerRows,
    ...rows.map(({ cells }): Row => cells.map((value) => (
      value instanceof Date ? { value, type: Date, format: "dd mmm yyyy" } : { value, type: String, wrap: true }
    ))),
    [],
    [{ value: generation, columnSpan: columns.length, height: 18, textColor: "#516277" }],
  ];

  await writeExcelFile(data, {
    sheet: "PMS Training & Compliance",
    columns: columns.map((column, index) => ({
      width: shortMatrix && index === 0 ? 55 : index < matrix.identityColumnCount ? 28 : Math.max(20, column.length + 3),
    })),
    stickyRowsCount: printHeaderEnd,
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
          "xl/workbook.xml": {
            transformElementContent: (tag, content) => tag === "definedNames"
              ? `${content ?? ""}<definedName name="_xlnm.Print_Titles" localSheetId="0">'PMS Training &amp; Compliance'!$${printHeaderStart}:$${printHeaderEnd}</definedName>`
              : content,
          },
          "xl/worksheets/sheet{id}.xml": {
            transformElementAttributes: (tag, attrs) => tag === "pageSetup" ? { ...attrs, fitToWidth: "1", fitToHeight: "0" } : attrs,
            transform: (xml) => {
              const file = "xl/worksheets/sheet{id}.xml";
              const fitted = insertElementMarkupAccordingToOrderOfSiblings(xml, file, "worksheet",
                '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
              return insertElementMarkupAccordingToOrderOfSiblings(fitted, file, "worksheet",
                `<headerFooter><oddFooter>&amp;L${generation}</oddFooter></headerFooter>`);
            },
          },
        },
      },
    }],
  }).toFile(matrixFileName(sample, "xlsx"));
}
