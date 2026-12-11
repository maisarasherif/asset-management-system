---
name: "Porto Marine Services Asset Management"
description: "Visual system for the shared Porto shell and the AMS asset dashboard."
colors:
  navy: "#071e37"
  navy-raised: "#112f50"
  aqua: "#afe9e6"
  aqua-focus: "#7ce4df"
  action-blue: "#006ce0"
  white: "#ffffff"
  mist: "#eaf0f7"
  table-header: "#e8eef5"
  ink: "#101f31"
  muted: "#445975"
  shell-line: "#cbd8e5"
  rail-text: "#edf4fb"
  rail-muted: "#c2d4e6"
  success: "#00802f"
  warning: "#855900"
  error: "#db0000"
typography:
  shell:
    fontFamily: 'Open Sans, "Helvetica Neue", Arial, sans-serif'
  page-heading:
    fontSize: "2.5rem"
    lineHeight: 1.14
    letterSpacing: "-0.025em"
  asset-heading:
    fontSize: "2.3rem"
    fontWeight: 750
    lineHeight: 1.12
    letterSpacing: "-0.02em"
  queue-heading:
    fontSize: "1.45rem"
  asset-id:
    fontFamily: 'Consolas, "Liberation Mono", monospace'
    fontSize: "0.88rem"
    fontWeight: 650
    lineHeight: 1.4
rounded:
  control: "8px"
  photo: "14px"
  container: "16px"
  action: "20px"
  avatar: "50%"
spacing:
  filter-gap: "8px"
  shell-inset: "24px"
  dashboard-inset: "clamp(16px, 2vw, 32px)"
components:
  workspace-button:
    backgroundColor: "{colors.white}"
    textColor: "{colors.action-blue}"
    rounded: "{rounded.action}"
  certificate-search:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.control}"
  asset-picker:
    backgroundColor: "{colors.navy-raised}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    height: "51px"
  active-destination:
    backgroundColor: "{colors.aqua}"
    textColor: "{colors.navy}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  asset-summary:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.container}"
  certificate-queue:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.container}"
---

# Design System for Porto Marine Services Asset Management

## Overview

**Porto Marine operations**

The shared shell gives operators a recognizable place to work. Its navy rail keeps the current destination visible, and white content surfaces make asset details and certificate risk easy to scan.

On the AMS dashboard, the selected asset leads into the certificate status and operating-hours charts, then the work-order and certificate lists. On wide layouts, Certificate status sits beside Work Orders, and the compact Certificate action queue sits beside Operating hours. On narrow layouts, both charts come before Work Orders, followed by the queue.

**Key characteristics**

- Porto mark and product on the left of the white header, with account access on the right.
- Navy navigation with aqua for the current destination and subtle depth contours at the foot of the desktop rail.
- White Cloudscape work surfaces on a cool mist dashboard canvas.

## Colors

- **Navy and raised navy** anchor the rail and its asset picker. Aqua identifies the current destination and highlights the selected asset ID in the picker. A brighter aqua defines rail focus.
- **White, mist, and the shell divider** frame the work area. A slightly deeper tint identifies desktop queue column headings. Ink carries dashboard headings, while muted ink carries record metadata. AMS destinations and section headings share light rail text. Muted rail text supports labels and disclosure chevrons.
- **Cloudscape action blue** identifies workspace actions, links, and focus on light surfaces. Cloudscape success, warning, and error colors pair with icons and status text.

**The Navigation and Status Rule.** Use aqua for current location and pair certificate status colors with the Cloudscape icon and label.

## Typography

The shell uses Open Sans and Cloudscape supplies the base component typography. The page title (2.5rem) and asset name (2.3rem, weight 750) lead the reading order, followed by the queue heading (1.45rem). The page title and asset name step down to 1.85rem and 1.65rem at 700px and below.

The asset ID uses Consolas or Liberation Mono. Desktop queue cells use tabular numerals for consistent date figures.

## Layout

The shared shell has a sticky header and a 264px navigation rail. At 1101px and above, the rail stays open. Below 1101px, Cloudscape opens navigation on demand. The current asset name wraps within its selector so the asset reference and dropdown remain visible. At 760px and below, the header reduces to 58px and the account trigger displays initials. At 360px and below, the logo link and header triggers use tighter horizontal padding.

The dashboard uses a centered 112rem maximum width with fluid gutters. Place the breadcrumb and page title before the asset summary. At wider widths, the asset photo takes about 40% of the card and the queue filters sit beside the table heading. At 700px and below, the photo moves above the record and the queue uses Cloudscape Cards, with filters above the results. Search takes its own row at 460px and below.

## Elevation & Depth

Depth comes from the separation of white work surfaces, mist canvas, and thin borders. The contour texture stays at the base of the desktop rail, below its navigation groups. Cloudscape supplies the overlay and control elevation.

## Shapes

The asset photo clips to the card's leading edge on desktop and its top edge when stacked. Use the Cloudscape container, input, and button shapes for content surfaces and controls. The rail's current destination and asset picker use the same small corner radius as the inputs.

## Components

- **Navigation.** Use Cloudscape AppLayout and SideNavigation. Keep the current asset above the AMS destinations where applicable. Mark the current link with `aria-current`, bold navy text, and aqua fill. Keep names visible alongside navigation icons, with visible keyboard focus.
- **Actions and filters.** Use Cloudscape Button for the labeled **Open workspace** action, ButtonDropdown for secondary actions, and Cloudscape inputs and selects for search and filters. Keep the visible name for the workspace action and an accessible name for icon-triggered menus.
- **Asset summary.** Use a Cloudscape Container for the record. Show the asset name, ID, and status with available location and project metadata. Show the actual asset photo when it loads, and give record details the full card when the photo is absent.
- **Certificate queue.** Use Cloudscape Table for the wider view and Cloudscape Cards for narrow screens. Both views carry the certificate link, component, status, and expiry, with the same filtering and pagination. Use a StatusIndicator for the icon and text.
- **Asset workspace.** Keep asset-wide search and the Category filter above the scrollable component tree. Use navy on pale blue-gray for main categories, dark teal for indented sub-categories, and a blue outline and tint for the selected component. The selected branch opens by default, and other categories load their components when expanded. Give the details and certificates most of the extra space on wide desktops. Show certificate renewal under the linked name and timing under expiry. Certificate records use a four-column table or one card per record when the pane is narrow.

**The Cloudscape Rule.** Start new workflows with Cloudscape components and reuse the shared Porto shell for product identity and navigation.
