---
version: 1
slug: "src-features-dashboard-dashboardpage-tsx-613d1919"
primary_target: "ams-frontend-cloudscape/src/features/dashboard/DashboardPage.tsx"
related_targets: ["ams-frontend-cloudscape/src/components/layout/AppShellLayout.tsx"]
---

# Asset dashboard and shared shell
Mode: Operate. The dashboard serves AMS operators and administrators reviewing an asset, its certificate risk, and its next operational actions.

## Direction contract
- THESIS: Keep the active asset and its certificate queue in the first reading sequence inside a recognizably Porto Marine shell.
- OWN-WORLD: Ink navy with subtle bathymetric contours on the navigation rail, aqua on the active destination, a white header, and a cool mist canvas around Cloudscape work surfaces.
- STORY: Identify the active asset, see the earliest expiries, filter or open a certificate, or enter the workspace from the header. Supporting maintenance and reporting follow.
- FIRST VIEWPORT: Logo and product on the left, account on the right. The navy rail shows the current asset, with room for its name to wrap, and highlights the active location. The dashboard shows the breadcrumb and title beside Open workspace, the asset record with photo when available, then the certificate queue.
- FORM: seed: none (pinned). "build the original mockup into the real Asset Management dashboard. Keep Cloudscape, remove both Help controls"
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
