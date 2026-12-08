import type { TrainingMatrix } from "../training-matrix/trainingMatrixData";

export const sampleRecordTypes = [
  { id: "first-aid", label: "First Aid & CPR" },
  { id: "h2s", label: "H2S Awareness" },
  { id: "work-at-height", label: "Working at Height" },
  { id: "contract", label: "Employment Contract" },
  { id: "induction", label: "Safety Induction" },
  { id: "emirates-id", label: "Residency / Emirates ID" },
  { id: "passport", label: "Passport Number" },
  { id: "legacy-passport", label: "Passport (Legacy)" },
] as const;

export type SampleRecordType = (typeof sampleRecordTypes)[number]["id"];

export const sampleIdColumns = [
  { id: "emirates-id-number", label: "Emirates ID Number" },
  { id: "passport-number", label: "Passport Number" },
] as const;

type SampleIdColumn = (typeof sampleIdColumns)[number]["id"];
export type SampleIdSources = Record<SampleIdColumn, SampleRecordType>;
export type SampleColumn = SampleRecordType | SampleIdColumn;

const sampleExpiryColumns = sampleRecordTypes.map(({ id, label }) => ({
  id,
  label: id === "passport" ? "Passport Number (expiry)" : label,
}));

export const sampleColumns = [...sampleIdColumns, ...sampleExpiryColumns];

type SampleRecord = { expires?: string; number?: string };

export interface SamplePerson {
  id: string;
  name: string;
  records: Partial<Record<SampleRecordType, SampleRecord>>;
}

export const samplePeople: SamplePerson[] = [
  {
    id: "amina",
    name: "Amina Al Mazrouei",
    records: {
      "emirates-id": { number: "000-0000-0000001-0", expires: "2026-10-15" },
      "first-aid": { expires: "2027-06-18" },
      h2s: { expires: "2027-04-30" },
      "work-at-height": { expires: "2026-11-20" },
      contract: { expires: "2028-03-31" },
      induction: {},
    },
  },
  {
    id: "daniel",
    name: "Daniel D’Souza",
    records: {
      passport: { number: "00012345", expires: "2029-02-10" },
      "first-aid": { expires: "2027-01-14" },
      "work-at-height": { expires: "2027-08-12" },
      contract: { expires: "2026-11-30" },
    },
  },
  {
    id: "fatima",
    name: "Fatima Al Mansoori",
    records: {
      "emirates-id": { number: "000-0000-0000002-0", expires: "2028-07-26" },
      passport: { number: "DEMO002", expires: "2028-06-02" },
      "first-aid": { expires: "2027-04-02" },
      h2s: { expires: "2028-01-18" },
      induction: {},
    },
  },
  {
    id: "marco",
    name: "Marco Santos",
    records: {
      "legacy-passport": { number: "DEMO004", expires: "2026-10-09" },
      h2s: { expires: "2027-05-03" },
      "work-at-height": { expires: "2027-10-22" },
      contract: { expires: "2027-08-31" },
    },
  },
  {
    id: "noor",
    name: "Noor Ahmed",
    records: {
      "emirates-id": { expires: "2027-09-24" },
      h2s: { expires: "2027-06-07" },
      induction: {},
    },
  },
];

export function buildSampleMatrix(
  people: SamplePerson[],
  selectedColumns: SampleColumn[],
  idSources: SampleIdSources,
): TrainingMatrix {
  const ids = sampleIdColumns.filter(({ id }) => selectedColumns.includes(id));
  const types = sampleExpiryColumns.filter(({ id }) => selectedColumns.includes(id));
  return {
    headers: [{ label: "Name" }, ...ids.map(({ label }) => ({ label })), ...types.map(({ label }) => ({ label }))],
    identityColumnCount: 1 + ids.length,
    rows: people.map((person) => ({
      id: person.id,
      cells: [
        person.name,
        ...ids.map(({ id }) => person.records[idSources[id]]?.number ?? "-"),
        ...types.map(({ id }) => {
          const expiry = person.records[id]?.expires;
          return expiry ? new Date(`${expiry}T00:00:00Z`) : "-";
        }),
      ],
    })),
  };
}

