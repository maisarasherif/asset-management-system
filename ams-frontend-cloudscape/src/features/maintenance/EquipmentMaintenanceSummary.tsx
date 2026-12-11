
import { FormField, Input, StatusIndicator, Textarea } from "@cloudscape-design/components";
import { useState } from "react";
import { updateAssetWorkingHours } from "../../lib/api/ams";
import type { Asset } from "../../types/ams";
import { Dialog } from "./shared";
import { wholeUnits } from "./validation";

export function Availability({ quarantined, status = "ACTIVE" }: { quarantined?: boolean; status?: Asset["status"] }) {
  const unavailable = quarantined;
  return <StatusIndicator type={unavailable ? "error" : status === "INACTIVE" ? "stopped" : "success"}>
    {unavailable ? "Red tag · Quarantined" : status === "INACTIVE" ? "Inactive" : "Green tag · Available"}
  </StatusIndicator>;
}

export function MeterDialog({ asset, close }: { asset: Asset; close: () => void }) {
  const [hours, setHours] = useState(String(asset.working_hours));
  const [note, setNote] = useState(asset.working_hours_note);
  return <Dialog title="Update working hours" close={close} disabled={!wholeUnits(hours, asset.working_hours)}
    submit={() => updateAssetWorkingHours(asset.asset_id, { working_hours: Number(hours), note })}>
    <FormField label="Working hours"><Input ariaLabel="Working hours" inputMode="numeric" value={hours} onChange={({ detail }) => setHours(detail.value)} /></FormField>
    <FormField label="Meter note"><Textarea ariaLabel="Meter note" value={note} onChange={({ detail }) => setNote(detail.value)} /></FormField>
  </Dialog>;
}
