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

Compare route authorization, session response and navigation before and after each transition. Check the same user’s independent HR/Admin permissions.

**Planning references**

- [Role changes leave existing sessions on the previous role](../../../docs/audits/bug-audit.md#L46) · High (P1)
- [The product access API accepts AMS changes that have no effect](../../../docs/audits/bug-audit.md#L78) · High (P3)

## Comments

### 13 December 2026 · Resolution

The owner confirmed that an active AMS Product Access assignment should govern permissions and navigation for ordinary accounts after a staged transition. A suspended or revoked assignment removes access to the AMS Product. A Client still needs a separate project assignment. HR/Admin Product Access is independent.

The code currently reads roles from several places. The active-session check reads account status and the stored token, while route middleware and browser guards still use the role from the session. Certificate publication and maintenance technician eligibility read the account role directly. The shared admin route group also contains user management, which needs its own authority during transition. [Session query](../../../ams-server/db/queries/users.sql#L82), [route groups](../../../ams-server/routes/protectedRoutes.go#L21), [browser session provider](../../../ams-frontend-cloudscape/src/providers/AuthProvider.tsx#L225), [certificate publication](../../../ams-server/db/queries/certificate_issuance.sql#L51), [technician eligibility](../../../ams-server/db/queries/maintenance.sql#L117)

#### Effective access

- Validate the session and load current account status and Platform Administrator authority from the database on each protected request. Use the token to identify the session. Build current AMS role and product visibility from the same access rules used by the routes. Changes take effect on the next server request after commit.
- Keep a product-only denial scoped to that product. Return a distinguishable authorization denial for a valid session. On that denial or when a tab regains focus, refresh product access and the session view. Drop cached views for access the user lost and move them to an available product or a no-access view. An account-wide invalid session still follows existing sign-in behavior.
- Preserve the existing Super Admin exception and certificate signer boundaries. An AMS Admin assignment grants AMS permissions, including ordinary signer rules, and leaves Platform Administration and existing delegated user management under their separate account checks. Client routes still require Client access and the applicable project grant. The existing Super Admin exception does not add eligibility for Client-only routes.
- Apply the same rules to AMS reads and writes, product discovery, role-sensitive asset filters, maintenance and technician eligibility, certificate approval, recovery and final publication. Final publication must check current authority after storage, so a change during document preparation cannot publish under an earlier grant. Tests should cover both cookie and bearer sessions. Existing signed download URLs keep their configured lifetime.

#### Rollout

1. Add the authoritative AMS access resolver and product information without changing response shapes used by existing clients. Update supported clients to use product-specific roles for navigation, login routing and data fetching. Until cutover, present effective legacy permissions consistently. Make pending AMS assignments clear to administrators and keep their persisted status available for migration.
2. Seed missing assignments from existing roles for current ordinary AMS users and Clients. Make seeding repeatable and preserve existing rows, including suspensions. At cutover, an explicit suspension denies access. For a conflicting role that would grant different or greater authority, require review before applying the change. For example, retain User-level access for a current User with a conflicting Admin assignment until the promotion is approved. If the roles have no safe equivalent, hold the affected transition for review. AMS Viewer has no existing AMS route policy. Treat existing Viewer values as conflicts and reject new unsupported AMS role assignments until a Viewer policy is defined. Keep HR/Admin Viewer support.
3. Verify consistent server behavior for existing and new sessions, accounts with both products, and clients during the staged rollout. Switch route authorization and product discovery together. Shut off legacy role fallback once missing assignments have been handled, conflicts have been reviewed and every serving instance uses the new rules. A legacy request that tries to change AMS access through the account role must receive an explicit response directing the caller to Product Access. Missing, revoked and suspended assignments must never fall back to granting AMS access after cutover.
4. Rehearse fallback with the same enforcement rules. A failed cutover may pause the change or roll back to a build that still honors the authoritative assignments. Once suspensions and revocations are enforced, returning to raw account-role checks would restore access and is unsafe.

#### Acceptance evidence

- **Go and PostgreSQL.** Cover the assignment matrix for Admin, User, Client, missing, suspended and revoked access. Keep fixtures for Super Admin, delegated user administration and HR/Admin-only access. Rehearse fresh install and upgrade with an idempotent backfill, no automatic escalation and no reassignment after a revocation. Pause a certificate issuance after storage, revoke the original approver’s AMS access, and verify publication does not change the current certificate.
- **Newman.** Compare login, session, product discovery, representative AMS routes, client document access, maintenance and authorized role changes. Use existing tokens before and after a change. Cover a valid session denied AMS and still permitted HR/Admin. Plan dedicated coverage using the existing [admin API suite](../../../tests/regression/api/admin-surface-regression.postman_collection.json) and [HR/Admin API suite](../../../tests/regression/api/hr-admin-product.postman_collection.json) as references.
- **Playwright.** Keep two tabs open while changing access. Check refresh on focus or denial, clearance of cached AMS data after revocation, correct Client navigation and continued HR/Admin use. Verify previously allowed delegated user management and role-specific signer behavior. Use [session regressions](../../../tests/regression/e2e/auth-cookie-session.spec.ts), [user-management permissions](../../../tests/regression/e2e/user-management-permissions.spec.ts) and [client portal regressions](../../../tests/regression/e2e/client-asset-certificates.spec.ts) as references.
- Include the dedicated tests in the runner and testing handoff as required by the [testing guide](../../../tests/regression/TESTING_GUIDE.md). Cutover requires matching route and navigation outcomes, a reviewed upgrade result with no unexplained access changes, and a rehearsal showing that suspension survives fallback.
