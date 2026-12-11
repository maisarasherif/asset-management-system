---
version: 1
slug: "src-features-dashboard-dashboardpage-tsx-613d1919"
primary_target: "ams-frontend-cloudscape/src/features/dashboard/DashboardPage.tsx"
related_targets: ["ams-frontend-cloudscape/src/components/layout/AppShellLayout.tsx"]
---

# Asset dashboard and shared shell
Mode: Operate. The dashboard serves AMS operators and administrators reviewing an asset, its certificate risk, and its next operational actions.

## Direction contract
- THESIS: Establish the active asset, then show the dashboard and work orders before the certificate queue.
- OWN-WORLD: Ink navy with subtle bathymetric contours on the navigation rail, aqua on the active destination, a white header, and a cool mist canvas around Cloudscape work surfaces.
- STORY: Identify the active asset, review certificate status and operating hours, then act on open work orders and upcoming certificate expiries. The compact queue shows five certificates per page beneath Work Orders on wide layouts.
- FIRST VIEWPORT: Logo and product on the left, account on the right. The navy rail shows the current asset and highlights the active location. The asset record leads into the dashboard. Work Orders shares the first row on wide layouts. On narrow layouts, both charts precede Work Orders and the certificate queue comes last.
- FORM: seed: none (pinned). "build the original mockup into the real Asset Management dashboard. Keep Cloudscape, remove both Help controls"
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
