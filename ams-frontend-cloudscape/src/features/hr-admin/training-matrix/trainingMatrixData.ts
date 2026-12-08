import type { HRTrainingMatrixRow } from "../../../types/ams";
import { formatDocumentDate } from "../hrAdminDates";

type MatrixCell = string | Date;

export interface TrainingMatrix {
  columns: string[];
  identityColumnCount: number;
  rows: { id: string; cells: MatrixCell[] }[];
}

export const identityFields = [
  { key: "emirates-id-number", label: "Emirates ID Number", defaultType: "Residency / Emirates ID" },
  { key: "passport-number", label: "Passport Number", defaultType: "Passport Number" },
] as const;

export interface TrainingMatrixColumn {
  label: string;
  kind: "number" | "expiry";
  recordTypeId: string;
}

export function buildTrainingMatrix(records: HRTrainingMatrixRow[], columns: TrainingMatrixColumn[]): TrainingMatrix {
  const people = new Map<string, { name: string; records: Map<string, HRTrainingMatrixRow> }>();
  for (const record of records) {
    let person = people.get(record.person_id);
    if (!person) {
      person = { name: record.full_name, records: new Map() };
      people.set(record.person_id, person);
    }
    if (record.record_type_id) person.records.set(record.record_type_id, record);
  }

  return {
    columns: ["Name", ...columns.map(({ label }) => label)],
    identityColumnCount: 1 + columns.filter(({ kind }) => kind === "number").length,
    rows: Array.from(people, ([id, { name, records }]) => ({
      id,
      cells: [name, ...columns.map(({ kind, recordTypeId }) => {
        const record = records.get(recordTypeId);
        if (kind === "number") return record?.document_number || "-";
        return record?.expiry_date ? new Date(`${record.expiry_date}T00:00:00Z`) : "-";
      })],
    })),
  };
}

export function displayMatrixCell(cell: MatrixCell) {
  return cell instanceof Date ? formatDocumentDate(cell.toISOString()) : cell;
}
