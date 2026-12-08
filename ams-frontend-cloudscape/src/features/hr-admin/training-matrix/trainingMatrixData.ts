import type { HRTrainingMatrixRow } from "../../../types/ams";
import { formatDocumentDate } from "../hrAdminDates";

type MatrixCell = string | Date;

export interface TrainingMatrix {
  headers: { label: string; subcolumns?: readonly string[] }[];
  identityColumnCount: number;
  rows: { id: string; cells: MatrixCell[] }[];
}

export function matrixHeaderRows({ headers }: TrainingMatrix) {
  const grouped = headers.some(({ subcolumns }) => subcolumns);
  const first = headers.map(({ label, subcolumns }) => ({
    label,
    colSpan: subcolumns?.length ?? 1,
    rowSpan: grouped && !subcolumns ? 2 : 1,
  }));
  const second = headers.flatMap(({ subcolumns }) =>
    subcolumns?.map((label) => ({ label, colSpan: 1, rowSpan: 1 })) ?? []
  );
  return grouped ? [first, second] : [first];
}

export function buildTrainingMatrix(records: HRTrainingMatrixRow[], columns: { id: string; label: string }[]): TrainingMatrix {
  const people = new Map<string, { name: string; role: string; records: Map<string, HRTrainingMatrixRow> }>();
  for (const record of records) {
    let person = people.get(record.person_id);
    if (!person) {
      person = { name: record.full_name, role: record.role_title || "-", records: new Map() };
      people.set(record.person_id, person);
    }
    if (record.record_type_id) person.records.set(record.record_type_id, record);
  }

  return {
    headers: [{ label: "Name" }, { label: "Role title" }, ...columns.map(({ label }) => ({ label, subcolumns: ["Expiry", "Number"] }))],
    identityColumnCount: 2,
    rows: Array.from(people, ([id, { name, role, records }]) => ({
      id,
      cells: [name, role, ...columns.flatMap(({ id }) => {
        const record = records.get(id);
        return [record?.expiry_date ? new Date(`${record.expiry_date}T00:00:00Z`) : "-", record?.document_number || "-"];
      })],
    })),
  };
}

export function displayMatrixCell(cell: MatrixCell) {
  return cell instanceof Date ? formatDocumentDate(cell.toISOString()) : cell;
}
