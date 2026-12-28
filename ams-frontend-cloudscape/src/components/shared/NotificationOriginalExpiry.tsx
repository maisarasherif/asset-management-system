import { Box } from "@cloudscape-design/components";
import type { CertificateNotificationTask } from "../../types/ams";
import { formatCalendarDate } from "../../utils/format";

export function NotificationOriginalExpiry({ source_type, expiry_date }: Pick<CertificateNotificationTask, "source_type" | "expiry_date">) {
  if (source_type !== "certificate_expiry" && source_type !== "hr_admin_compliance_expiry") return null;
  return <Box fontSize="body-s" color="text-body-secondary">
    {expiry_date ? `Original expiry: ${formatCalendarDate(expiry_date)}` : "Original expiry date unavailable"}
  </Box>;
}
