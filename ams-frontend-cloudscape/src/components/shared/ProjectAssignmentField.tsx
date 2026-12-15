import { FormField } from "@cloudscape-design/components";
import { searchProjects } from "../../lib/api/ams";
import { humanizeEnum } from "../../utils/format";
import { PagedSelect } from "./PagedSelect";

export function ProjectAssignmentField({ projectId, projectName, description, onChange }: {
  projectId?: string | null;
  projectName?: string;
  description?: string;
  onChange: (projectId: string, projectName: string) => void;
}) {
  const selected = projectName ? {
    label: projectId ? projectName : projectName + " (unresolved)",
    value: projectId ?? "",
  } : null;

  return (
    <FormField label="Assigned project" description={description}>
      <PagedSelect label="Assigned project" queryKey={["projects", "assignment-picker"]}
        allLabel="No project - warehouse"
        load={(page, search) => searchProjects({ page, search, limit: 20 })}
        getOption={(project) => ({
          label: project.project_name,
          value: project.project_id,
          description: humanizeEnum(project.status),
        })}
        selected={selected}
        onSelect={(option) => onChange(option?.value ?? "", option?.label ?? "")}
      />
    </FormField>
  );
}
