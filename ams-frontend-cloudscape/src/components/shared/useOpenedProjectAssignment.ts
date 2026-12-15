import { useState } from "react";

export function useOpenedProjectAssignment(recordId: string | undefined, record: {
  assigned_project: string;
  assigned_project_id?: string | null;
} | undefined) {
  const [opened, setOpened] = useState<{ recordId: string; id: string; name: string }>();
  if (recordId && record && opened?.recordId !== recordId) {
    const assignment = { recordId, id: record.assigned_project_id ?? "", name: record.assigned_project };
    setOpened(assignment);
    return assignment;
  }
  return opened?.recordId === recordId ? opened : undefined;
}
