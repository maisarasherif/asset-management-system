import { Alert, Box, Button, FormField, Modal, SpaceBetween, Textarea } from "@cloudscape-design/components";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { archiveCertificate } from "../../lib/api/ams";
import { ApiError } from "../../lib/api/client";
import { useFlashbar } from "../../providers/flashbar-context";

export function CertificateArchiveAction({ certificateId }: { certificateId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const cache = useQueryClient();
  const { success } = useFlashbar();
  const archive = useMutation({
    mutationFn: () => archiveCertificate(certificateId, reason.trim()),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["certificate", certificateId] }),
        ...["certificates", "dashboard", "asset-certificate-summary", "assets", "maintenance"].map(
          (key) => cache.invalidateQueries({ queryKey: [key] })
        ),
      ]);
      success("Certificate archived", "The certificate and its history remain on the original component.");
      setOpen(false);
    },
  });
  const failure = archive.error;
  const blocker = failure instanceof ApiError && failure.body && typeof failure.body === "object" &&
    "issuance_id" in failure.body && typeof failure.body.issuance_id === "string"
    ? failure.body.issuance_id : null;

  return <>
    <Button onClick={() => { archive.reset(); setReason(""); setOpen(true); }}>Archive certificate</Button>
    {open && <Modal visible header="Archive certificate" closeAriaLabel="Close archive certificate"
      onDismiss={() => { if (!archive.isPending) setOpen(false); }}
      footer={<Box float="right"><SpaceBetween direction="horizontal" size="xs">
        <Button disabled={archive.isPending} onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="primary" loading={archive.isPending} disabled={!reason.trim() || reason.trim().length > 500}
          onClick={() => archive.mutate()}>Archive</Button>
      </SpaceBetween></Box>}>
      <SpaceBetween size="m">
        <Box>The certificate will stay on this component. AMS will stop tracking its expiry and sending reminders.</Box>
        {failure && <Alert type="error">
          {failure.message}
          {blocker && <Box margin={{ top: "xs" }}>Approval {blocker}. Use Issuance history to resolve it.</Box>}
        </Alert>}
        <FormField label="Archive reason">
          <Textarea ariaLabel="Archive reason" value={reason} disabled={archive.isPending}
            onChange={({ detail }) => setReason(detail.value)} />
        </FormField>
      </SpaceBetween>
    </Modal>}
  </>;
}
