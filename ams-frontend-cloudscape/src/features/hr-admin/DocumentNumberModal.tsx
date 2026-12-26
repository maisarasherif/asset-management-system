import { isStaleEdit } from "../../lib/api/client";
import { Alert, Box, Button, FormField, Input, Modal, SpaceBetween } from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { correctComplianceDocumentNumber, getComplianceDocumentNumber } from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import type { ComplianceRecord } from "../../types/ams";

export function DocumentNumberModal({ record, onDismiss }: { record: ComplianceRecord; onDismiss: () => void }) {
  const { session } = useAuth();
  const { success, error } = useFlashbar();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<{ versionId: string; updatedAt: string; number: string } | null>(null);
  const numberQuery = useQuery({
    queryKey: ["hr-admin", "document-number", session?.userId, record.record_id],
    queryFn: ({ signal }) => getComplianceDocumentNumber(record.record_id, signal),
    gcTime: 0,
    staleTime: 0,
  });
  const save = useMutation({
    mutationFn: ({ versionId, number, updatedAt }: { versionId: string; updatedAt: string; number: string }) =>
      correctComplianceDocumentNumber(record.record_id, versionId, number, updatedAt),
    onError: (err) => {
      if (isStaleEdit(err)) {
        error("Document number not saved", err.message);
        onDismiss();
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["hr-admin"] });
      success("Document number saved", "The current issued version was updated.");
      onDismiss();
    },
  });
  const number = draft?.number ?? numberQuery.data?.document_number ?? "";
  const tooLong = Array.from(number.trim()).length > 100;

  return (
    <Modal
      visible
      header="Edit document number"
      onDismiss={() => { if (!save.isPending) onDismiss(); }}
      footer={
        <SpaceBetween direction="horizontal" size="xs">
          <Button disabled={save.isPending} onClick={onDismiss}>Cancel</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={!numberQuery.data || draft === null || tooLong}
            onClick={() => {
              if (draft) save.mutate({ ...draft, number: number.trim() });
            }}
          >
            Save document number
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="m">
        <Box>{record.type_name} · {record.subject_name || record.display_id}</Box>
        {save.isError && <Alert type="error">{save.error.message}</Alert>}
        {numberQuery.isPending && <Box>Loading document number…</Box>}
        {numberQuery.isError && (
          <Alert type="error" action={<Button onClick={() => void numberQuery.refetch()}>Retry</Button>}>
            {numberQuery.error.message}
          </Alert>
        )}
        {numberQuery.data && (
          <FormField
            label="Document number"
            description="This updates the number for the current issued version."
            constraintText="Up to 100 characters. Clear the field to remove the number."
            errorText={tooLong ? "Enter up to 100 characters." : undefined}
          >
            <Input
              value={number}
              autoComplete={false}
              spellcheck={false}
              disabled={save.isPending}
              onChange={({ detail }) => {
                const { version_id: versionId, updated_at: updatedAt } = numberQuery.data;
                setDraft((current) => ({ updatedAt: current?.updatedAt ?? updatedAt, versionId: current?.versionId ?? versionId, number: detail.value }));
              }}
            />
          </FormField>
        )}
      </SpaceBetween>
    </Modal>
  );
}
