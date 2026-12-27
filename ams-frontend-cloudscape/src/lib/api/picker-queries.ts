import { searchProjects, searchTestTypes } from "./ams";

export const projectPickerQuery = {
  queryKey: ["projects", "picker"] as const,
  load: (page: number, search: string) => searchProjects({ page, search, limit: 20 }),
};

export const staffTestTypePickerQuery = {
  queryKey: ["test-types", "staff-picker"] as const,
  load: (page: number, search: string) => searchTestTypes({ page, search, limit: 20 }),
};
