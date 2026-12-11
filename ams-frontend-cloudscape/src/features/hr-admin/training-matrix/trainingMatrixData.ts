import type { HRTrainingMatrixRow } from "../../../types/ams";
import { documentDateInput, formatDocumentDate } from "../hrAdminDates";

type MatrixCell = string | Date;
type RecordSubcolumn = "Expiry" | "Number";

export interface TrainingMatrix {
  headers: { label: string; subcolumns?: readonly RecordSubcolumn[] }[];
  identityColumnCount: number;
  rows: { id: string; cells: MatrixCell[] }[];
}

export const matrixDisplaySubcolumns = { Expiry: "Expiry Date", Number: "S.N" } as const;

export function matrixHeaderRows({ headers }: TrainingMatrix, subcolumnNames?: Readonly<Record<RecordSubcolumn, string>>) {
  const grouped = headers.some(({ subcolumns }) => subcolumns);
  const first = headers.map(({ label, subcolumns }) => ({
    label,
    colSpan: subcolumns?.length ?? 1,
    rowSpan: grouped && !subcolumns ? 2 : 1,
  }));
  const second = headers.flatMap(({ subcolumns }) =>
    subcolumns?.map((column) => ({ label: subcolumnNames?.[column] ?? column, colSpan: 1, rowSpan: 1 })) ?? []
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
    headers: [{ label: "Name" }, { label: "Role title" }, ...columns.map(({ label }) => ({ label, subcolumns: ["Expiry", "Number"] as const }))],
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

const expiryStyles = {
  expired: { backgroundColor: "#fce4e4", color: "#8a1c1c", description: "Expired" },
  amber: { backgroundColor: "#ffd8a8", color: "#744300", description: "Expires within 30 days" },
  yellow: { backgroundColor: "#fff5b5", color: "#5f4800", description: "Expires within 60 days" },
} as const;

export function matrixExpiryReference(date: Date) {
  return Date.parse(documentDateInput(date.toISOString()));
}

export function matrixExpiryStyle(cell: MatrixCell, today: number) {
  if (!(cell instanceof Date)) return undefined;
  // SQL supplies a Dubai calendar date, represented here at midnight UTC.
  const days = (cell.getTime() - today) / 86_400_000;
  if (days < 0) return expiryStyles.expired;
  if (days <= 30) return expiryStyles.amber;
  if (days <= 60) return expiryStyles.yellow;
  return undefined;
}
