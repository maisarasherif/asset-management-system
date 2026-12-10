# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The system serves internal administrators and operators who manage assets, components, certificates, routine maintenance, catalog configuration, scheduler runs, and client access. It also serves read-only internal users and client users who need to inspect assigned project assets and certificate records without unnecessary operational controls.

## Product Purpose

AMS helps Porto Marine Services keep asset records, component structure, certificate status, expiry dates, competency data, and project access in one operational workspace. Success means users can identify certificate risk quickly, move from an asset to its components and certificates without losing context, and perform administrative changes with confidence.

## Positioning

AMS is Porto Marine Services' operational asset workspace. It connects each asset to its components, maintenance work, and certificate records so staff can move from an expiry risk to the affected equipment and its certification history.

## Operating Context

- Internal operators review certificate status and upcoming expiries, then open the relevant asset and component to inspect the records. Administrators also maintain certificates, catalog settings, and client project access.
- Read-only internal users and client users inspect records within their access. Clients see the assets and certificates assigned through their projects.
- AMS and HR/Admin are separate products on the shared Asset Management Platform. This brief covers AMS. Users with access to both can switch products, and each product has its own roles and navigation.

## Capabilities and Constraints

- Product access and roles govern what users can see and do.
- Cloudscape is the application component system. New features use Cloudscape components.

## Brand Personality

Precise, operational, and calm. The interface should feel trustworthy for marine and industrial compliance work, with enough polish for executive review but without decorative dashboard theatrics.

## Brand Commitments

Use the existing Porto Marine Services identity and logo.

## Evidence on Hand

- [Project README](README.md) for implemented capabilities, including component tracking, certificate expiry alerts, and role-based access.
- [Domain glossary](CONTEXT.md) for product boundaries and terminology around assets, maintenance, certificates, and issuance.
- [UI guidance](UI.md) for existing workflow decisions and preferred terminology.
- [Porto Marine Services logo](ams-frontend-cloudscape/public/porto-marine-logo.svg) for the approved company mark.

## Anti-references

Avoid generic AWS-console blandness, marketing-style SaaS hero patterns, decorative cards, ambiguous icon-only controls, and heavy visual treatments that compete with task completion. Avoid making operational workflows feel like a sales dashboard.

## Product Principles

- Keep asset context visible while users move through related workflows.
- Make compliance risk scannable before asking users to inspect details.
- Prefer clear operational language over abstract product copy.
- Make actions and records available according to the user's product role and project access.
- Use visual emphasis for state, priority, and current location, not decoration.

## Accessibility & Inclusion

Aim for WCAG AA. The UI should remain usable with keyboard navigation, visible focus states, sufficient contrast, reduced motion preferences, and non-color status cues for certificate validity and operational risk.
