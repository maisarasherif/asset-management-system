import { Alert, Box, Button, Modal, SpaceBetween } from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { getComplianceVersionForEdit } from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import type { ComplianceRecord } from "../../types/ams";
import { documentDateInput } from "./hrAdminDates";
import { renewalDraft } from "./hrAdminRegistry";
import { RecordEditorModal } from "./RecordEditorModal";

export function EditComplianceRecordModal({ record, onDismiss }: { record: ComplianceRecord; onDismiss: () => void }) {
  const { session } = useAuth();
  const current = useQuery({
    queryKey: ["hr-admin", "compliance-edit", session?.userId, record.record_id],
    queryFn: ({ signal }) => getComplianceVersionForEdit(record.record_id, signal),
    staleTime: Infinity,
    gcTime: 0,
  });

  if (current.data) {
    const version = current.data;
    return (
      <RecordEditorModal
        editor={{
          ...renewalDraft(record),
          mode: "edit",
          subject_name: record.subject_name || record.subject_id,
          record_type_name: record.type_name,
          version_id: version.version_id,
          version_updated_at: version.updated_at,
          issue_date: documentDateInput(version.issue_date),
          expiry_date: documentDateInput(version.expiry_date),
          document_file: version.document_file,
          document_number: version.document_number ?? "",
          issuing_authority: version.issuing_authority,
          notes: version.notes,
        }}
        onSaved={onDismiss}
        onDismiss={onDismiss}
      />
    );
  }

  return (
    <Modal visible header="Edit/Renew" onDismiss={onDismiss}>
      <SpaceBetween size="s">
        {current.isError ? (
          <Alert type="error" action={<Button onClick={() => void current.refetch()}>Retry</Button>}>
            The current record could not be loaded.
          </Alert>
        ) : <div role="status"><Box>Loading the current record…</Box></div>}
      </SpaceBetween>
    </Modal>
  );
}
