# Choose the authority for AMS access and active sessions

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

Which role or Product Access assignment governs AMS routes, the product switcher and existing sessions during a change?

Consider an active administrator moved to CLIENT while a second tab remains open, a suspended AMS assignment, a staff member with no AMS row and a super administrator who also uses HR/Admin. How should older tokens and clients learn about a change, and when can the legacy role fallback be retired?

**Proposed phase 1 regression check**

Compare route authorization, session response and navigation before and after each transition. Verify that ordinary administrators open their assigned product and Super Admin can open both.

**Planning references**

- [Role changes leave existing sessions on the previous role](../../../docs/audits/bug-audit.md#L46) · High (P1)
- [The product access API accepts AMS changes that have no effect](../../../docs/audits/bug-audit.md#L78) · High (P3)

## Comments

### 13 December 2026 · Resolution, revised 16 December 2026

The owner confirmed that an active AMS Product Access assignment governs permissions and navigation for ordinary AMS accounts from a single production cutover. Only Super Admin can use both products. An administrator created for Asset Management stays in Asset Management. An administrator created for HR/Admin stays in HR/Admin. A Client still needs a separate project assignment.

The code currently reads roles from several places. The active-session check reads account status and the stored token, while route middleware and browser guards still use the role from the session. Certificate publication and maintenance technician eligibility read the account role directly. The shared admin route group also contains user management, which needs its own authority during transition. [Session query](../../../ams-server/db/queries/users.sql#L82), [route groups](../../../ams-server/routes/protectedRoutes.go#L21), [browser session provider](../../../ams-frontend-cloudscape/src/providers/AuthProvider.tsx#L225), [certificate publication](../../../ams-server/db/queries/certificate_issuance.sql#L51), [technician eligibility](../../../ams-server/db/queries/maintenance.sql#L117)

#### Effective access

- Validate the session and load current account status and Platform Administrator authority from the database on each protected request. Use the token to identify the session. Build current AMS role and product visibility from the same access rules used by the routes. Changes take effect on the next server request after commit.
- Keep the existing account suspension check on protected requests. Give the browser a distinct suspension response so it can use the existing sign-out flow, clear cached account data and show **Your account is suspended** at sign-in. Apply this on the first response confirming suspension or when the browser rechecks on focus.
- Resolve ordinary users to their assigned product at sign-in and enforce that product in both the server and navigation. If the sole product assignment is suspended or revoked, close its views and sign out with a message that identifies the product access change. An ordinary permission denial inside the user's product should still be shown on the affected action. Show the product switcher for Super Admin.
- Preserve the existing Super Admin exception and certificate signer boundaries. An AMS Admin assignment grants AMS permissions, including ordinary signer rules, and leaves Platform Administration and existing delegated user management under their separate account checks. Client routes still require Client access and the applicable project grant. The existing Super Admin exception does not add eligibility for Client-only routes.
- Apply the same rules to AMS reads and writes, product discovery, role-sensitive asset filters, maintenance and technician eligibility, certificate approval, recovery and final publication. Final publication must check current authority after storage, so a change during document preparation cannot publish under an earlier grant. Tests should cover both cookie and bearer sessions. Existing signed download URLs keep their configured lifetime.

#### Rollout

1. Prepare and verify the access resolver, product discovery and browser changes together on an isolated copy. Keep response shapes compatible with existing clients. Verify each product with existing and new sessions, Super Admin and the Client portal before release.
2. Backfill missing AMS assignments for confirmed AMS users and Clients before opening the new release to traffic. Preserve the role within the assigned product and keep explicit suspensions. A shared account role such as Admin or User cannot establish the product on its own. Review ambiguous accounts, existing assignments to both products and any proposed increase in authority before cutover. Treat existing AMS Viewer values as conflicts. Keep HR/Admin Viewer support. Seeding happens during cutover preparation so accounts revoked later stay revoked.
3. Switch every serving instance, route checks, product discovery and browser navigation together in one release. Product Access takes effect on every subsequent request as soon as a change is saved. Missing, suspended and revoked assignments deny AMS from the first request after cutover. A request to change AMS access through the legacy account role receives a response directing the caller to Product Access.
4. Rehearse fallback with the same enforcement rules. A failed cutover may pause the change or roll back to a build that still honors the authoritative assignments. Once suspensions and revocations are enforced, returning to raw account-role checks would restore access and is unsafe.

#### Acceptance evidence

- **Go and PostgreSQL.** Cover the assignment matrix for Admin, User, Client, missing, suspended and revoked access. Keep fixtures for Super Admin, delegated user administration and HR/Admin-only access. Rehearse fresh install and upgrade with an idempotent backfill, no automatic escalation and no reassignment after a revocation. Pause a certificate issuance after storage, revoke the original approver’s AMS access, and verify publication does not change the current certificate.
- **Newman.** Compare login, session, product discovery, representative routes, client document access, maintenance and authorized role changes. Use existing tokens before and after account suspension or revocation of the sole product. Check that ordinary AMS and HR/Admin administrators can open their own product, that cross-product requests are denied and that Super Admin can open both. Plan dedicated coverage using the existing [admin API suite](../../../tests/regression/api/admin-surface-regression.postman_collection.json) and [HR/Admin API suite](../../../tests/regression/api/hr-admin-product.postman_collection.json) as references.
- **Playwright.** Keep a second administrator signed in while Super Admin suspends the account. On the affected tab's first protected response, verify sign-out, removal of cached data and the suspension message. Repeat for removal of an ordinary user's sole product access, check that each type of administrator lands in its assigned product, and verify the Super Admin switcher, Client navigation, delegated user management and signer behavior. Use [session regressions](../../../tests/regression/e2e/auth-cookie-session.spec.ts), [user-management permissions](../../../tests/regression/e2e/user-management-permissions.spec.ts) and [client portal regressions](../../../tests/regression/e2e/client-asset-certificates.spec.ts) as references.
- Include the dedicated tests in the runner and testing handoff as required by the [testing guide](../../../tests/regression/TESTING_GUIDE.md). Cutover requires matching route and navigation outcomes, a reviewed upgrade result with no unexplained access changes, and a rehearsal showing that suspension survives fallback.

### 16 December 2026 · Account creation and management decision

User Administration creates a shared login without assigning it to a product. Super Admin can grant a product role through the Product Access API. HR/Admin has compliance administration screens, while creating, updating and suspending login accounts uses the shared User Administration screen in AMS. The agreed single-product rule requires a reliable way to set the account's product and role at creation and show them when managing the account. [Account creation](../../../ams-server/controllers/userController.go#L289), [Product Access routes](../../../ams-server/routes/protectedRoutes.go#L150), [HR/Admin navigation](../../../ams-frontend-cloudscape/src/components/layout/AppShellLayout.tsx#L200)

The owner chose an HR/Admin Users page with authority limited to HR/Admin accounts. Super Admin creates the first HR/Admin administrator and is the only role that can appoint or manage administrators in either product. AMS and HR/Admin administrators manage ordinary accounts in their own product. The consolidated plan covers account setup, delegated management, P3 enforcement, sign-out, the single cutover, and regression checks. [P3 and HR/Admin user management plan](../hr-admin-user-management-and-p3.md)
