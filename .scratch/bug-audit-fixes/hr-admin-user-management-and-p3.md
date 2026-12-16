# P3 and HR/Admin user management

16 December 2026

## Outcome

Product Access determines where ordinary users sign in and what they can do. Each ordinary account belongs to Asset Management or HR/Admin. **Super Admin can use both products** and creates the first HR/Admin administrator. HR/Admin administrators then manage their own product's users from a **Users** page inside HR/Admin. Deploy the change in one production cutover. [Access decision](./issues/01-access.md)

Today, the shared Administration page creates a login, Super Admin grants HR/Admin access through the Product Access API, and AMS still checks the account's sign-in role on many routes. When the entire account is suspended, the server blocks requests, but the browser can keep showing the app. This plan ties account creation, product assignment, access checks, and sign-out together. [Account creation](../../ams-server/controllers/userController.go#L245) · [Product Access API](../../ams-server/routes/protectedRoutes.go#L150) · [Account suspension check](../../ams-server/middleware/authMiddleware.go#L88)

The current HR/Admin routes require an active HR/Admin assignment. AMS currently grants many staff routes by shared account role and automatically lists AMS for non-Client accounts. The shared user directory filters by role and account status across the full account table. These paths need product checks for the stated boundary to hold in both directions. [HR/Admin route guard](../../ams-server/routes/protectedRoutes.go#L290) · [AMS staff routes](../../ams-server/routes/protectedRoutes.go#L161) · [Product discovery](../../ams-server/controllers/platformController.go#L44) · [User directory query](../../ams-server/db/queries/users.sql#L1)

## Who manages access

| Actor | Planned authority |
| --- | --- |
| **Super Admin** | Switch between both products. Open HR/Admin → Users from the first deployment. Create the first HR/Admin administrator. Appoint, edit, suspend, reactivate, or delete administrator accounts in either product. Perform direct account password resets. Resolve accounts whose intended product is unclear. |
| **HR/Admin Administrator** | Open HR/Admin → Users. Create, edit, suspend, reactivate, and delete HR/Admin Users and Viewers. Assign ordinary HR/Admin roles to those accounts. |
| **HR/Admin User or Viewer** | Use HR/Admin features allowed by their assigned role. Use Account for their own profile. |
| **AMS Administrator** | Use AMS Administration to create, edit, suspend, reactivate, and delete AMS Users and Clients. Assign ordinary AMS roles to those accounts. |
| **AMS Client** | Use the Client portal with an active AMS Client assignment and the applicable project grant. |

Only Super Admin can grant an administrator role or change an administrator account. Apply that rule to both products and to direct API requests. Direct account password resets use the existing Super Admin permission. [Current administrator checks](../../ams-server/controllers/userController.go#L37) · [Current password reset permission](../../ams-server/controllers/userController.go#L517)

## Account creation and the HR/Admin Users page

1. **Create the first HR/Admin administrator.** Super Admin opens **HR/Admin → Users**, selects **Add user**, enters the account details, and selects **Administrator**. Saving creates the shared login, its HR/Admin assignment, and the audit entry in one database transaction. The new administrator signs in and lands in HR/Admin.
2. **Delegate day-to-day management.** HR/Admin administrators use the same page for their product. The directory shows name, email, HR/Admin role and account or product access status. Show actions and role choices according to the confirmed authority above. Use the existing form and table patterns from AMS Administration. Show a clear result for an email already in use and keep the existing account with its assigned product.
3. **Enforce the boundary in Go and PostgreSQL.** Scope lists, searches, and mutations to the actor's product. Check the target's current role and any requested new role before each account change, including direct API requests. Serialize grants and role changes for the same account so two concurrent saves cannot grant both products to an ordinary account. Reuse current account and Product Access data, with one assigned product for ordinary users even when their access is inactive. [Product Access schema](../../ams-server/db/migrations/000039_hr_admin_platform_foundation.up.sql#L9)
4. **Save changes and audit entries together.** Use the agreed account audit rule for creation, role and status changes, password resets, and the required session updates. Record the actor, target, product and change through the existing audit flow. If a required write fails, roll back the operation. [Account audit decision](./issues/06-administration.md)

## P3 authorization and what the user sees

- **One source of product permissions.** Resolve current Product Access on protected requests. Use it for AMS routes, Client portal access, product discovery, sign-in routing, and the browser menu. Keep Super Admin authority tied to the current account. A product administrator role grants authority within that product. Recheck authority when publishing a certificate after its document has been stored. [Current AMS routes](../../ams-server/routes/protectedRoutes.go#L161) · [HR/Admin access check](../../ams-server/middleware/productAccessMiddleware.go#L17) · [Certificate publication](../../ams-server/db/queries/certificate_issuance.sql#L51)
- **Role changes take effect as soon as they are saved.** The next server request uses the updated role, including requests from sessions that were already open. An open tab refreshes its access and navigation when it receives a denial or returns to focus.
- **Whole-account suspension signs the user out.** When the browser first receives a suspension response, it clears the session and cached account data, returns to sign-in, and shows **Your account is suspended**.
- **Loss of the sole product also signs the user out.** Use a product-specific message such as **Your HR/Admin access has been suspended**. A permission denial for an individual action while the user retains product access appears on that action.

## Single production cutover

1. Rehearse the migration and the complete browser and API workflow against an isolated copy. Inventory existing assignments, including suspended assignments, and report accounts with ambiguous or conflicting products. Keep confirmed HR/Admin accounts in HR/Admin. Backfill an AMS assignment only for confirmed AMS users or Clients and preserve their current role and project grants.
2. Resolve ambiguities and unsupported role values before cutover. Apply the final migration, access checks, and web UI in one coordinated release. Reopen AMS and HR/Admin when every serving instance applies Product Access. The first request after cutover uses the same rule across product discovery, login, browser navigation, and APIs.
3. Verify that an ordinary account has one product, Super Admin can use both, suspended accounts lose access, and normal work continues for each agreed role. A fallback must preserve those access decisions. Pause the affected operations if a fallback build cannot enforce them.

## Regression checks

### Product isolation

- Sign in separately as an AMS Administrator and User, an HR/Admin Administrator, User and Viewer, and Super Admin. For each ordinary account, verify the product entry, navigation, direct page links, and product data API calls. Cross-product requests must return an access denial. Super Admin can open both products.
- Verify that the Users page, search results, paginated totals, account details, and user-management audit entries only include the administrator's own product. A direct lookup of another product's account must return the same result as an unknown account ID. Verify that attempting to update, suspend, delete, or change a role on such an account leaves the target untouched.
- For ordinary Users and Viewers, verify that user-management screens and API actions require the administrator role. Where staff need an operational lookup, such as an AMS technician picker, return only the eligible people and fields needed for that product's workflow.

| Layer | Acceptance coverage |
| --- | --- |
| **Go and PostgreSQL** | Rehearse migration from the prior schema with confirmed, suspended, missing, and conflicting assignments. Exercise concurrent assignment attempts, isolated user lists and updates, rollback on audit failure, and a certificate publication whose approver loses access before publication. Verify that a first HR/Admin administrator can be created when HR/Admin has no administrators. |
| **Newman** | Extend the HR/Admin and admin regression collections. Create the first HR/Admin administrator as Super Admin, sign in as that administrator, and verify ordinary HR/Admin account actions. Check that both product administrators are denied when they attempt to grant an administrator role, change an administrator account, or manage a user from the other product. Check existing cookie and bearer sessions after role changes and suspensions. Verify the Client project grant. |
| **Playwright** | Extend the maintained HR/Admin product and session specs. Use the real Users page to set up the first administrator, then use a separate browser session for delegated HR management. Check the product menu, direct sign-in destination, and the suspension message when a second signed-in tab makes its next request. Verify that ordinary action errors leave access to the rest of the product available. |

Run the focused Go, Newman and Playwright checks on the isolated runner, followed by the broader `maintenance-final` profile before release. Record the test files, exact commands, results, and cutover evidence in the testing guide during implementation. [Testing guide](../../tests/regression/TESTING_GUIDE.md#test-every-completed-feature-step)
