# Multi-product access for regular accounts

**Status:** Proposed.

Let a person use one account to access both AMS and HR/Admin without receiving Super Admin privileges. A Platform Administrator could grant a separate Product Role in each product. For example, the same user could be an AMS Administrator and an HR/Admin Viewer. The Product Switcher would show the products the user can access, and each product would enforce its own role.

Today, a regular account can have one Product Access assignment. The database enforces that limit, and the server rejects attempts to add a second product. [Database constraint](../ams-server/db/migrations/000069_single_product_access.up.sql#L4) · [Assignment handler](../ams-server/controllers/platformController.go#L98)

Implementation would need changes to the database constraint, account management, session handling, and Product Switcher. Existing assignments should carry forward. Suspending one product assignment should leave the other available, while suspending the account should block both.

Verify that a dual-access user can switch products, that a role in one product grants no authority in the other, and that suspending either assignment leaves only the active product available. Confirm which role combinations are allowed before implementation, including whether AMS Client access can coexist with HR/Admin access.
