import { Box } from "@cloudscape-design/components";
import { matrixTitle } from "./matrixBranding";
import {
  displayMatrixCell, matrixDisplaySubcolumns, matrixExpiryReference, matrixExpiryStyle, matrixHeaderRows,
  type TrainingMatrix,
} from "./trainingMatrixData";
import "./trainingMatrix.css";

export function TrainingMatrixPreview({ matrix }: { matrix: TrainingMatrix }) {
  if (!matrix.rows.length) {
    return <Box color="text-body-secondary">Select personnel to preview their records.</Box>;
  }

  const today = matrixExpiryReference(new Date());
  return (
    <div className="training-matrix-scroll" role="region" aria-label="Scrollable matrix preview" tabIndex={0}>
      <table className="training-matrix-grid" aria-label={matrixTitle}>
        {matrix.headers.map(({ subcolumns }, index) => <colgroup key={index} span={subcolumns?.length ?? 1} />)}
        <thead>
          {matrixHeaderRows(matrix, matrixDisplaySubcolumns).map((row, index) => (
            <tr key={index}>
              {row.map(({ label, colSpan, rowSpan }, index) => (
                <th key={index} scope={colSpan > 1 ? "colgroup" : "col"} colSpan={colSpan} rowSpan={rowSpan}>{label}</th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {matrix.rows.map(({ id, cells }) => (
            <tr key={id}>
              <th scope="row">{displayMatrixCell(cells[0])}</th>
              {cells.slice(1).map((cell, index) => {
                const expiry = matrixExpiryStyle(cell, today);
                return (
                  <td key={index} translate="no" title={expiry?.description}
                    style={expiry && { backgroundColor: expiry.backgroundColor, color: expiry.color }}>
                    {displayMatrixCell(cell)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
