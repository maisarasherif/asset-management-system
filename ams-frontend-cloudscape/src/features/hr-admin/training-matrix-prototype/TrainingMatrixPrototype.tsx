// Throwaway UI prototype for choosing personnel, Record Types, and ID sources for a client attachment.
import {
  Alert, AppLayout, Box, Button, Checkbox, Container, ContentLayout, ExpandableSection, FormField, Header,
  Select, SpaceBetween,
} from "@cloudscape-design/components";
import { useState } from "react";
import { RouterLink } from "../../../components/shared/RouterLink";
import { downloadTrainingMatrixExcel } from "../training-matrix/downloadTrainingMatrixExcel";
import { downloadTrainingMatrixPdf } from "../training-matrix/downloadTrainingMatrixPdf";
import { matrixLogoUrl, matrixTitle } from "../training-matrix/matrixBranding";
import { TrainingMatrixPreview } from "../training-matrix/TrainingMatrixPreview";
import {
  buildSampleMatrix, sampleColumns, sampleIdColumns, samplePeople, sampleRecordTypes,
  type SampleColumn, type SampleIdSources, type SamplePerson, type SampleRecordType,
} from "./sampleTrainingMatrix";

const downloads = { Excel: downloadTrainingMatrixExcel, PDF: downloadTrainingMatrixPdf };
type DownloadFormat = keyof typeof downloads;

function PersonPicker({ people, onChange }: { people: SamplePerson[]; onChange: (people: SamplePerson[]) => void }) {
  return (
    <fieldset className="training-matrix-picker">
      <legend>People to include</legend>
      <SpaceBetween size="s">
        <Checkbox
          checked={people.length === samplePeople.length}
          indeterminate={people.length > 0 && people.length < samplePeople.length}
          onChange={({ detail }) => onChange(detail.checked ? samplePeople : [])}
        >
          Select all personnel
        </Checkbox>
        {samplePeople.map((person) => (
          <Checkbox
            key={person.id}
            checked={people.includes(person)}
            onChange={({ detail }) => onChange(
              detail.checked
                ? samplePeople.filter((candidate) => candidate === person || people.includes(candidate))
                : people.filter((candidate) => candidate !== person),
            )}
          >
            {person.name}
          </Checkbox>
        ))}
      </SpaceBetween>
    </fieldset>
  );
}

function ColumnPicker({ selected, onChange }: {
  selected: SampleColumn[];
  onChange: (columns: SampleColumn[]) => void;
}) {
  return (
    <fieldset className="training-matrix-picker">
      <legend>Columns to include</legend>
      <SpaceBetween size="s">
        <Checkbox
          checked={selected.length === sampleColumns.length}
          indeterminate={selected.length > 0 && selected.length < sampleColumns.length}
          onChange={({ detail }) => onChange(detail.checked ? sampleColumns.map(({ id }) => id) : [])}
        >
          Select all columns
        </Checkbox>
        {sampleColumns.map(({ id, label }) => (
          <Checkbox
            key={id}
            checked={selected.includes(id)}
            onChange={({ detail }) => onChange(detail.checked ? [...selected, id] : selected.filter((column) => column !== id))}
          >
            {label}
          </Checkbox>
        ))}
      </SpaceBetween>
    </fieldset>
  );
}

const idSourceOptions = sampleRecordTypes.map(({ id, label }) => ({ value: id, label }));

function IdSource({ label, source, onChange }: {
  label: string;
  source: SampleRecordType;
  onChange: (type: SampleRecordType) => void;
}) {
  return (
    <FormField label={label}>
      <Select
        ariaLabel={label}
        options={idSourceOptions}
        selectedOption={idSourceOptions.find(({ value }) => value === source) ?? null}
        onChange={({ detail }) => {
          const option = idSourceOptions.find(({ value }) => value === detail.selectedOption.value);
          if (option) onChange(option.value);
        }}
      />
    </FormField>
  );
}

function ExportWorkflow() {
  const [selected, setSelected] = useState<SamplePerson[]>(samplePeople.slice(0, 3));
  const [columns, setColumns] = useState<SampleColumn[]>(["first-aid", "h2s", "contract"]);
  const [idSources, setIdSources] = useState<SampleIdSources>({
    "emirates-id-number": "emirates-id",
    "passport-number": "passport",
  });
  const [downloading, setDownloading] = useState<DownloadFormat | null>(null);
  const [downloaded, setDownloaded] = useState<{ format: DownloadFormat; count: number } | null>(null);
  const [error, setError] = useState<DownloadFormat | null>(null);
  const matrix = buildSampleMatrix(selected, columns, idSources);
  const selectedIdColumns = sampleIdColumns.filter(({ id }) => columns.includes(id));

  async function download(format: DownloadFormat) {
    setError(null);
    setDownloaded(null);
    setDownloading(format);
    try {
      await downloads[format](matrix, new Date(), true);
      setDownloaded({ format, count: matrix.rows.length });
    } catch {
      setError(format);
    } finally {
      setDownloading(null);
    }
  }

  const buttons = (
    <div className="training-matrix-actions">
      <Button
        iconName="download"
        variant="primary"
        loading={downloading === "PDF"}
        disabled={!selected.length || downloading === "Excel"}
        onClick={() => void download("PDF")}
      >
        Download PDF
      </Button>
      <Button
        iconName="download"
        loading={downloading === "Excel"}
        disabled={!selected.length || downloading === "PDF"}
        onClick={() => void download("Excel")}
      >
        Download Excel
      </Button>
    </div>
  );

  return (
    <SpaceBetween size="m">
      {error && <Alert type="error">The {error} file could not be generated. Try downloading again.</Alert>}
      <div className="training-matrix-builder">
        <SpaceBetween size="m">
          <Container header={<Header variant="h2">Client team</Header>}>
            <PersonPicker people={selected} onChange={setSelected} />
          </Container>
          <Container header={<Header variant="h2" counter={`(${columns.length})`}>Records to include</Header>}>
            <ColumnPicker selected={columns} onChange={setColumns} />
          </Container>
        </SpaceBetween>
        <Container
          header={<Header variant="h2" counter={`(${selected.length})`} actions={buttons}>Matrix preview</Header>}
          footer={selectedIdColumns.length > 0 && (
            <ExpandableSection headerText="ID number sources" variant="footer">
              <div className="training-matrix-id-sources">
                {selectedIdColumns.map(({ id, label }) => (
                  <IdSource
                    key={id}
                    label={`${label} source`}
                    source={idSources[id]}
                    onChange={(source) => setIdSources((current) => ({ ...current, [id]: source }))}
                  />
                ))}
              </div>
            </ExpandableSection>
          )}
        >
          <TrainingMatrixPreview matrix={matrix} />
        </Container>
      </div>
      <div role="status">
        {downloaded && (
          <Box color="text-body-secondary">
            {downloaded.format} download started for {downloaded.count} {downloaded.count === 1 ? "person" : "people"}.
          </Box>
        )}
      </div>
    </SpaceBetween>
  );
}

export default function TrainingMatrixPrototype() {
  return (
    <AppLayout
      navigationHide
      toolsHide
      breadcrumbs={<RouterLink to="/hr-admin/persons">HR / Admin Persons</RouterLink>}
      content={
        <ContentLayout
          header={
            <div className="training-matrix-header">
              <img src={matrixLogoUrl} width={224} height={48} alt="Porto Marine Services" />
              <Header variant="h1" description="Select personnel and records to preview the client attachment.">
                {matrixTitle}
              </Header>
            </div>
          }
        >
          <SpaceBetween size="l">
            <Alert type="info">Prototype with fictional personnel and compliance records.</Alert>
            <ExportWorkflow />
          </SpaceBetween>
        </ContentLayout>
      }
    />
  );
}
