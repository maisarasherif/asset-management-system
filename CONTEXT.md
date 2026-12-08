# Asset Management Platform

The Asset Management Platform contains shared capabilities and separate products for operational asset management and administration compliance.

## Language

**Platform**:
The shared base that provides cross-product capabilities such as identity, notification delivery, scheduler execution, storage, and audit.
_Avoid_: App, module, service

**AMS Product**:
The product workspace for assets, components, certificates, maintenance, catalog configuration, scheduler runs, and client access.
_Avoid_: Asset module, main app

**HR/Admin Product**:
The product workspace for person, vehicle, and company administration compliance records.
_Avoid_: HR module, administration module, AMS extension

**Product Access**:
The assignment that grants a user access to a specific product and defines their role inside that product.
_Avoid_: Global role, app permission

**Product Role**:
A user's authority within one product, such as ADMIN or USER. Product roles do not grant authority in other products.
_Avoid_: Global admin, system role

**HR/Admin Product Role**:
A Product Role within the HR/Admin Product. HR/Admin Product Roles are internal-only and do not include CLIENT.
_Avoid_: HR client, external admin role

**HR/Admin Administrator**:
An HR/Admin Product Role with full access to all HR/Admin Product data, including every Compliance Subject, Compliance Record, Compliance Document, and Product Notification Configuration.
_Avoid_: Limited admin, subject admin, document admin

**HR/Admin User**:
An HR/Admin Product Role that can view, download, create, and update HR/Admin Product records and documents, but cannot delete them or manage product configuration.
_Avoid_: Read-only user, document-limited user

**HR/Admin Viewer**:
An HR/Admin Product Role that can view and download HR/Admin Product records and documents, but cannot create, update, delete, or manage product configuration.
_Avoid_: Metadata-only viewer, external viewer

**Product Switcher**:
A platform-level control for users who have Product Access to more than one product. It is not part of any product's own navigation.
_Avoid_: HR menu item, app tab, module selector

**Product Surface**:
The navigation, pages, dashboards, search results, reports, and audit views that belong to one product. A Product Surface only shows data owned by that product unless an explicit cross-product relationship is being viewed.
_Avoid_: Shared app, combined dashboard, global workspace

**Product Route**:
A backend or frontend route namespace that belongs to one product and is guarded by Product Access.
_Avoid_: Module route, shared route, hidden tab

**Platform Administration**:
The platform-level surface for managing users, Product Access, and shared settings that are not owned by a single product.
_Avoid_: AMS admin, HR admin, user module

**Platform Administrator**:
A user with authority to manage Platform Administration, including Product Access and shared platform settings.
_Avoid_: Global admin, super admin, product admin

**Notification Delivery**:
A platform record of an attempted message or external task sent for a product-owned event.
_Avoid_: Scheduled task, email log, ClickUp log

**Notification Audit**:
A product-scoped view of Notification Deliveries for events owned by that product.
_Avoid_: Global scheduler log, shared notification page

**Notification Channel**:
A platform-supported delivery path such as email or ClickUp.
_Avoid_: Product notifier, alert type

**Product Notification Configuration**:
The product-specific recipients, external task destinations, and delivery settings used by Notification Channels. HR/Admin reminders use one HR/Admin Product Notification Configuration managed by HR/Admin Administrators.
_Avoid_: Global alert settings, shared recipients

**Platform Scheduler**:
The shared scheduler that runs product-owned expiry scans and uses Notification Deliveries for reminder delivery.
_Avoid_: AMS scheduler, HR scheduler, cron module

**Expiry Scan**:
A product-owned process that finds records requiring renewal reminders and submits them to the Platform Scheduler.
_Avoid_: Notification job, reminder script, cron task

**Scan Outcome**:
The product-scoped result of one Expiry Scan, including whether it completed, how many records it processed, and any failure that should be visible to that product.
_Avoid_: Scheduler result, cron status, batch result

**Compliance Record**:
A document-backed or authority-backed requirement that belongs to a Person, Vehicle, or Company and may need renewal.
_Avoid_: Certificate, qualification, license

**Compliance Record Version**:
One issued cycle of a Compliance Record, including its issue date, expiry date, and Compliance Document. Expiry reminders attach to current Compliance Record Versions; renewed versions supersede previous versions.
_Avoid_: Revision, replacement file, renewal row

**Compliance Document**:
The file attached to a Compliance Record. Compliance Documents may have stricter visibility than the Compliance Record metadata.
_Avoid_: Attachment, certificate file, upload

**Document Number**:
An optional identifier printed on a Compliance Document and captured on its Compliance Record Version. A renewal carries the number confirmed for the newly issued document.

**Emirates ID Number**:
The identifier printed on a Person's Emirates ID and captured on their Residency / Emirates ID Compliance Record. Adding or correcting the number preserves the issued cycle, its dates, and its Compliance Document.

**Passport Number**:
The identifier printed on a Person's passport and captured on their Passport Number Compliance Record.

**Training and Compliance Matrix**:
A client-facing report with one row per selected Person. For each attachment, HR selects which ID number columns to include and which Compliance Record Types to show as expiry columns. The matrix uses the relevant current issued cycles, including expired ones.

**Archive**:
The normal way to remove HR/Admin Product records from active use while preserving compliance history. Archive requires a reason.
_Avoid_: Delete, remove, purge

**Active Compliance Record**:
A Compliance Record that appears in active HR/Admin Product workflows and can be included in Expiry Scans.
_Avoid_: Current record, live document

**Archived Compliance Record**:
A Compliance Record preserved for history but excluded from active HR/Admin Product workflows and Expiry Scans.
_Avoid_: Deleted record, inactive document

**Compliance Record Type**:
A reusable definition of a Compliance Record that defines its expected subject type, name, renewal behavior, and document expectations.
_Avoid_: Test type, certificate type, document category

**Renewal Behavior**:
Whether a Compliance Record Type is renewable, one-time, or otherwise expected to produce expiry reminders. Renewable types require expiry dates; one-time types are excluded from Expiry Scans.
_Avoid_: Validity mode, expiry setting, test renewal mode

**Default Validity Duration**:
The suggested duration used to calculate an expiry date for a renewable Compliance Record Type. Users may override the suggested expiry date.
_Avoid_: Fixed expiry, validity rule

**Reminder Policy**:
The fixed day-offset reminder schedule used for renewable Compliance Record Types, defining when expiry reminders should be produced. Reminder Policy belongs to a Compliance Record Type, with the HR/Admin Product default used as fallback; each reminder fires once per current Compliance Record Version per Notification Channel.
_Avoid_: Alert threshold, cron schedule, notification tier setting

**Compliance Requirement**:
A rule that says a Compliance Subject is expected to have a specific Compliance Record Type.
_Avoid_: Required document, checklist item, missing certificate

**Compliance Subject**:
A Person, Vehicle, or Company that can have Compliance Records. An archived Compliance Subject excludes its Compliance Records from Expiry Scans.
_Avoid_: Owner, entity, holder, target

**Person**:
An individual whose Compliance Records are managed by the HR/Admin Product as a company responsibility. A Person is not an access identity and cannot inspect their own records by default.
_Avoid_: User, employee login, self-service profile

**Vehicle**:
A company-used vehicle that may require Compliance Records. A Vehicle is separate from an AMS Asset, though it may be linked to one when a real-world vehicle is also tracked operationally in the AMS Product.
_Avoid_: Car, automobile, fleet item

**Asset**:
An operational item tracked in the AMS Product for asset, component, certificate, maintenance, and client-access workflows.
_Avoid_: Vehicle, compliance subject

**Work Order**:
A record of Inspection or Maintenance work against one Asset or component in the shared Work Orders register. Maintenance Work Orders may record Spare Parts used and close when the work is recorded as complete. An Inspection Work Order closes when its linked Certificate Issuance completes.

**Inspection Work Order**:
A job for a pending test or a certificate due for renewal. The register carries one open Inspection Work Order per Certificate at a time and keeps completed cycles with their Certificate Issuance.

**Routine Maintenance Plan**:
A recurring service rule for an Asset or a component. An operating-hours threshold, calendar date, or the first of both triggers one open Work Order for the plan.

**Quarantine Zone**:
The register of red-tagged Assets and components. A red tag blocks assignment to a new project. An administrator can release the target after blocking Work Orders are resolved. The green tag indicates availability for use.

**Spare Parts Store**:
The Warehouse or the single store associated with a specific worksite project. Each store has its own on-hand counts by part number.

**Parts Usage**:
The quantity of a Spare Part consumed from a specific store on a Work Order. Saving usage decrements stock and records the entry together.

**Certificate**:
An AMS Product record of a test or certification for an Asset's component, with issue and expiry dates where applicable and an associated certificate document.
_Avoid_: Compliance Record, Compliance Document

**Generated Certificate**:
A certificate document produced by the AMS Product upon renewal, containing the competent person's details and signature or stamp together with the equipment, component, test details, and applicable IMCA references. The issued document and its source details remain as they were at issuance, independently of later profile changes.
_Avoid_: Uploaded certificate, Compliance Document

**Issued Certificate Number**:
The identifier printed on an individual Generated Certificate. It is distinct from the system certificate ID that tracks the certificate and its issuance history.
_Avoid_: System certificate ID, revision number

**Certificate Issuance**:
An approved generated or uploaded renewal of a Certificate, with an acting issuer and preserved source snapshot. A completed Certificate Issuance preserves its document, dates, and signer details in the Certificate's issuance history; an incomplete approval remains identifiable for retry or explicit abandonment.
_Avoid_: Upload event, revision, certificate record

**Renewal Preview**:
A temporary view of a Generated Certificate awaiting approval, with a placeholder in place of its final sequence. A Renewal Preview is not an issued document and consumes no certificate number.
_Avoid_: Issued certificate, permanent draft

**Legacy Upload**:
A historical or file-only compatibility upload recorded without a complete Certificate Issuance snapshot. Its file and recorded upload evidence remain available without reconstructing historical dates or signer details from current records. Combined history labels it Legacy and keeps its original stored document accessible.
_Avoid_: Issuance snapshot, reconstructed certificate

**External Renewal**:
An admin renews a Certificate by submitting an externally issued document, an eligible active Competent Person, and renewal dates together. Both ADMIN and SUPER_ADMIN retain the existing upload permission to select a competent person in an active category allowed by the certificate; the generated ADMIN self-signing rule and saved-signature requirement do not apply to external documents. The approval preserves source/signer details and the uploaded bytes' hash, size, file name, and content type. Storage is verified before file/dates/status and history are published together. Duplicate approval identity reuses the same record and object; failed or stale publication leaves the current certificate intact. The system does not rewrite the uploaded bytes, apply a saved signature, or allocate a PMS document number.
_Avoid_: Generated Certificate, reconstructed PDF, file upload followed by date patch

**Competent Person**:
An individual recognized within the AMS Product for a competency category and identified on a certificate. Their profile contains their name, organization, category, and an admin-managed signature/stamp for use on Generated Certificates.
_Avoid_: Platform User, HR/Admin Person, uploader

**Certificate Issuer**:
An admin who issues a Generated Certificate. A super admin may issue using any eligible Competent Person, while an ordinary admin may issue using only their own signing details and signature.
_Avoid_: Uploader, non-admin signer

**Signing Profile**:
The reusable personal details, competency category, and signature/stamp used to identify the signer on a Generated Certificate. An ordinary admin's Signing Profile belongs to their user account; a selectable Competent Person's Signing Profile belongs to their competent-person record.
Ordinary admins manage their organization and signature from Account. Their name comes from the user record; category assignment belongs to super admins. A signature is a validated PNG/JPEG image stored privately as a normalized 8-bit PNG, preserving dimensions and transparency, accessed through authenticated owner routes. Older 16-bit Signature Versions are converted only in rendering memory for PDF compatibility; their saved bytes and hashes remain unchanged.
Super admins manage the current signature of an existing Competent Person from Administration and may assign or clear an ordinary admin's signing category. Inactive profiles remain manageable, but cannot be selected for generated signing.
_Avoid_: User-to-competent-person link, login credentials

**Signer Eligibility**:
The current permission to select a Signing Profile for a specific Certificate. An active admin needs complete personal details, a saved Signature Version, and an active competency category allowed by the certificate. If the certificate has no category restrictions, any active category is permitted. Ordinary admins see only their own eligible account; super admins select from eligible active Competent Persons. The server revalidates eligibility when resolving a selection, preparing a Renewal Preview, validating its signed token, and saving a new approval. Approved issuance preserves that snapshot and Signature Version. Before publishing its document, the server rechecks the acting issuer's permission and the certificate's update version; later profile edits do not rewrite approved or completed content.
_Avoid_: Dropdown visibility as authorization, unrestricted impersonation, user-to-competent-person mapping

**Signature Version**:
A saved signature/stamp image that remains unchanged after it is created. A Signing Profile identifies its current Signature Version, while each Generated Certificate preserves the version used at issuance.
Replacing an image creates a separate stored object and preserves older versions. An image becomes current only after storage succeeds and its publication transaction confirms that a newer replacement has not already won. Failed or unfinished uploads retain persistent key metadata for recovery and cleanup.
_Avoid_: Current signature URL, replacement image

**Test Details**:
The test description and optional free-text remarks and measurements documented for a certificate renewal. Renewal signifies that the competent person found the test successful or satisfactory.
_Avoid_: Pass/fail workflow, certificate status, maintenance notes

**Company**:
The organization, legal branch, office, staff housing, warehouse, yard, or company-used location that may require Compliance Records.
_Avoid_: Premises, tenant, property, facility, account, client
