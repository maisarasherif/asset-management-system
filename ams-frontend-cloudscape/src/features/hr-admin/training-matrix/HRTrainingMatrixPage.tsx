import {
  Alert, Box, Button, Container, ContentLayout, ExpandableSection, FormField, Header, SpaceBetween,
} from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Select } from "../../../components/shared/OptimizedSelect";
import { PageEmpty, PageError, PageLoading } from "../../../components/shared/PageStates";
import { RouterLink } from "../../../components/shared/RouterLink";
import { getHRTrainingMatrixOptions, previewHRTrainingMatrix } from "../../../lib/api/ams";
import { useAuth } from "../../../providers/auth-context";
import type { HRTrainingMatrixOptions, HRTrainingMatrixSelection } from "../../../types/ams";
import { matrixTitle, matrixLogoUrl } from "./matrixBranding";
import { buildTrainingMatrix, identityFields, type TrainingMatrixColumn } from "./trainingMatrixData";
import { TrainingMatrixPicker } from "./TrainingMatrixPicker";
import { TrainingMatrixPreview } from "./TrainingMatrixPreview";

type DownloadFormat = "PDF" | "Excel";

function columnLabel(typeName: string) {
  return identityFields.some(({ label }) => label === typeName) ? `${typeName} (expiry)` : typeName;
}

function MatrixBuilder({ options }: { options: HRTrainingMatrixOptions }) {
  const { session } = useAuth();
  const [selectedPeople, setSelectedPeople] = useState<string[]>([]);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [sourceOverrides, setSourceOverrides] = useState<Record<string, string>>({});
  const [downloading, setDownloading] = useState<DownloadFormat | null>(null);
  const [downloadMessage, setDownloadMessage] = useState("");
  const [downloadError, setDownloadError] = useState<DownloadFormat | null>(null);

  const people = options.people.map(({ person_id, full_name, person_code, department }) => ({
    id: person_id,
    label: full_name,
    description: [person_code, department].filter(Boolean).join(" · "),
  }));
  const expiryOptions = options.record_types.map(({ record_type_id, type_name }) => ({
    id: record_type_id,
    label: columnLabel(type_name),
  }));
  const sourceOptions = options.record_types.map(({ record_type_id, type_name }) => ({
    value: record_type_id,
    label: type_name,
  }));
  const ids = identityFields.filter(({ key }) => selectedColumns.includes(key)).map((field) => {
    const defaultSource = sourceOptions.find(({ label }) => label === field.defaultType)
      ?? sourceOptions.find(({ label }) => label.trim().toLowerCase() === field.defaultType.toLowerCase());
    return {
      ...field,
      source: sourceOverrides[field.key] === undefined
        ? defaultSource
        : sourceOptions.find(({ value }) => value === sourceOverrides[field.key]),
    };
  });
  const expiryColumns = expiryOptions.filter(({ id }) => selectedColumns.includes(id));
  const selection: HRTrainingMatrixSelection = {
    person_ids: people.filter(({ id }) => selectedPeople.includes(id)).map(({ id }) => id),
    expiry_type_ids: expiryColumns.map(({ id }) => id),
    number_type_ids: Array.from(new Set(ids.flatMap(({ source }) => source ? [source.value] : []))),
  };
  const columns: TrainingMatrixColumn[] = [
    ...ids.map(({ label, source }) => ({ label, kind: "number" as const, recordTypeId: source?.value ?? "" })),
    ...expiryColumns.map(({ id, label }) => ({ label, kind: "expiry" as const, recordTypeId: id })),
  ];
  const preview = useQuery({
    queryKey: ["hr-admin", "training-matrix", session?.userId, "preview", selection],
    queryFn: ({ signal }) => previewHRTrainingMatrix(selection, signal),
    enabled: selection.person_ids.length > 0,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: "always",
  });
  const matrix = buildTrainingMatrix(preview.data ?? [], columns);
  const canDownload = preview.isSuccess && !preview.isFetching && matrix.rows.length > 0;

  async function download(format: DownloadFormat) {
    setDownloadError(null);
    setDownloadMessage("");
    setDownloading(format);
    const generatedAt = new Date();
    try {
      if (format === "PDF") {
        const { downloadTrainingMatrixPdf } = await import("./downloadTrainingMatrixPdf");
        await downloadTrainingMatrixPdf(matrix, generatedAt);
      } else {
        const { downloadTrainingMatrixExcel } = await import("./downloadTrainingMatrixExcel");
        await downloadTrainingMatrixExcel(matrix, generatedAt);
      }
      setDownloadMessage(`${format} download started for ${matrix.rows.length} ${matrix.rows.length === 1 ? "person" : "people"}.`);
    } catch {
      setDownloadError(format);
    } finally {
      setDownloading(null);
    }
  }

  const actions = (
    <div className="training-matrix-actions">
      <Button variant="primary" iconName="download" loading={downloading === "PDF"}
        disabled={!canDownload || downloading === "Excel"} onClick={() => void download("PDF")}>
        Download PDF
      </Button>
      <Button iconName="download" loading={downloading === "Excel"} disabled={!canDownload || downloading === "PDF"}
        onClick={() => void download("Excel")}>
        Download Excel
      </Button>
    </div>
  );

  return (
    <SpaceBetween size="m">
      <div className="training-matrix-builder">
        <SpaceBetween size="m">
          <Container header={<Header variant="h2" counter={`(${selection.person_ids.length})`}>Client team</Header>}>
            <TrainingMatrixPicker label="People to include" filterLabel="Search personnel" options={people}
              selected={selectedPeople} onChange={setSelectedPeople} />
          </Container>
          <Container header={<Header variant="h2" counter={`(${columns.length})`}>Records to include</Header>}>
            <TrainingMatrixPicker label="Columns to include" filterLabel="Search columns"
              options={[...identityFields.map(({ key, label }) => ({ id: key, label })), ...expiryOptions]}
              selected={selectedColumns} onChange={setSelectedColumns} />
          </Container>
        </SpaceBetween>
        <Container
          header={<Header variant="h2" counter={`(${matrix.rows.length})`} actions={actions}>Matrix preview</Header>}
          footer={ids.length > 0 && (
            <ExpandableSection headerText="ID number sources" variant="footer">
              <div className="training-matrix-id-sources">
                {ids.map(({ key, label, source }) => (
                  <FormField key={key} label={`${label} source`}>
                    <Select
                      ariaLabel={`${label} source`}
                      selectedOption={source ?? null}
                      options={sourceOptions}
                      placeholder="Choose a record type"
                      onChange={({ detail }) =>
                        setSourceOverrides((current) => ({ ...current, [key]: detail.selectedOption.value ?? "" }))
                      }
                    />
                  </FormField>
                ))}
              </div>
            </ExpandableSection>
          )}
        >
          <SpaceBetween size="m">
            {downloadError && <Alert type="error">The {downloadError} file could not be generated. Try downloading again.</Alert>}
            {preview.isError ? (
              <PageError description="The selected records could not be loaded." onRetry={() => void preview.refetch()} />
            ) : preview.isFetching ? (
              <PageLoading>Loading matrix preview…</PageLoading>
            ) : (
              <>
                {preview.isSuccess && matrix.rows.length < selection.person_ids.length && (
                  <Alert>Some selected personnel are no longer active. The matrix includes active personnel.</Alert>
                )}
                <TrainingMatrixPreview matrix={matrix} />
              </>
            )}
            <div role="status">{downloadMessage && <Box color="text-body-secondary">{downloadMessage}</Box>}</div>
          </SpaceBetween>
        </Container>
      </div>
    </SpaceBetween>
  );
}

export function HRTrainingMatrixPage() {
  const { session } = useAuth();
  const options = useQuery({
    queryKey: ["hr-admin", "training-matrix", session?.userId, "options"],
    queryFn: ({ signal }) => getHRTrainingMatrixOptions(signal),
    staleTime: 0,
  });

  return (
    <ContentLayout header={
      <div className="training-matrix-header">
        <img src={matrixLogoUrl} width={224} height={48} alt="Porto Marine Services" />
        <Header variant="h1" description="Select personnel and records to preview the client attachment.">
          {matrixTitle}
        </Header>
      </div>
    }>
      <SpaceBetween size="m">
        <RouterLink to="/hr-admin/persons">Back to Persons</RouterLink>
        {options.isPending ? <PageLoading>Loading personnel and record types…</PageLoading>
          : options.isError ? <PageError description="The matrix options could not be loaded." onRetry={() => void options.refetch()} />
          : options.data.people.length === 0 ? <PageEmpty title="No active personnel" description="Add active personnel in HR / Admin Persons." />
          : <MatrixBuilder options={options.data} />}
      </SpaceBetween>
    </ContentLayout>
  );
}
