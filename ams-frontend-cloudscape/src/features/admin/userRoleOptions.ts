import type { Role } from "../../types/ams";

export const AMS_ROLE_OPTIONS: { label: string; value: Role }[] = [
  { label: "User", value: "USER" },
  { label: "Client", value: "CLIENT" },
  { label: "Admin", value: "ADMIN" },
  { label: "Super Admin", value: "SUPER_ADMIN" },
];

export const HR_ROLE_OPTIONS: { label: string; value: Role }[] = [
  { label: "User", value: "USER" },
  { label: "Viewer", value: "VIEWER" },
  { label: "Administrator", value: "ADMIN" },
];

