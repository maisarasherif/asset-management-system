import { queryOptions } from "@tanstack/react-query";
import { listComplianceRecordTypes } from "../../lib/api/ams";
import type { ListQuery } from "../../lib/api/list-query";

export function complianceRecordTypeListOptions(filters: ListQuery & { page: number; limit: number }) {
  return queryOptions({
    queryKey: ["hr-admin", "compliance-record-types", filters],
    queryFn: () => listComplianceRecordTypes(filters.page, filters.limit, filters),
  });
}
