import { Box } from "@cloudscape-design/components";
import { matrixTitle } from "./matrixBranding";
import { displayMatrixCell, type TrainingMatrix } from "./trainingMatrixData";
import "./trainingMatrix.css";

export function TrainingMatrixPreview({ matrix }: { matrix: TrainingMatrix }) {
  if (!matrix.rows.length) {
    return <Box color="text-body-secondary">Select personnel to preview their records.</Box>;
  }

  return (
    <div className="training-matrix-scroll" role="region" aria-label="Scrollable matrix preview" tabIndex={0}>
      <table className="training-matrix-grid" aria-label={matrixTitle}>
        <thead>
          <tr>
            {matrix.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map(({ id, cells }) => (
            <tr key={id}>
              <th scope="row">{displayMatrixCell(cells[0])}</th>
              {cells.slice(1).map((cell, index) => (
                <td key={index} translate={index + 1 < matrix.identityColumnCount ? "no" : undefined}>
                  {displayMatrixCell(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
