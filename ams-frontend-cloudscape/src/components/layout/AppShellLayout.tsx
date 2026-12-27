import {
  AppLayout,
  BreadcrumbGroup,
  ButtonDropdown,
  Flashbar,
  SideNavigation,
  type SideNavigationProps,
} from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, matchPath, Outlet, useLocation, useNavigate } from "react-router-dom";
import { PagedSelect } from "../shared/PagedSelect";
import { getAsset, getClientAsset, listAssets, listClientAssets, logoutRequest } from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import type { Asset, ProductAccess, ProductKey, Role } from "../../types/ams";
import { trainingMatrixPath } from "../../features/hr-admin/training-matrix/path";
import "../../features/hr-admin/hr-workspace.css";

import "./app-shell.css";

const APP_LAYOUT_ARIA_LABELS = {
  navigation: "Primary navigation",
  navigationClose: "Close primary navigation",
  navigationToggle: "Open primary navigation",
  notifications: "Notifications",
};

const DESKTOP_NAVIGATION_QUERY = "(min-width: 1101px)";

type NavigationItem = {
  href: string;
  text: string;
};

type NavigationGroup = {
  label: string;
  items: NavigationItem[];
};

function roleDisplayName(role: Role | undefined) {
  switch (role) {
    case "SUPER_ADMIN":
      return "Top Administrator";
    case "ADMIN":
      return "Administrator";
    case "USER":
      return "User";
    case "VIEWER":
      return "Viewer";
    case "CLIENT":
      return "Client";
    default:
      return "User";
  }
}

function fallbackName(role: Role | undefined) {
  switch (role) {
    case "SUPER_ADMIN":
      return "Super Admin";
    case "ADMIN":
      return "Administrator";
    case "CLIENT":
      return "Client";
    default:
      return "User";
  }
}

function initialsForName(name: string) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return initials || "U";
}

function isDesktopNavigation() {
  return typeof window !== "undefined" && window.matchMedia(DESKTOP_NAVIGATION_QUERY).matches;
}

function productLabel(productKey: ProductKey) {
  switch (productKey) {
    case "HR_ADMIN":
      return "HR/Admin";
    case "AMS":
    default:
      return "Asset Management";
  }
}

function productHref(productKey: ProductKey) {
  return productKey === "HR_ADMIN" ? "/hr-admin" : "/dashboard";
}

function ProductSwitcher({
  currentProductKey,
  isClient,
  products,
}: {
  currentProductKey: ProductKey;
  isClient: boolean;
  products: ProductAccess[];
}) {
  const navigate = useNavigate();

  if (isClient) {
    return <span className="product-switcher__label">Client portal</span>;
  }

  if (products.length <= 1) {
    return <span className="product-switcher__label">{productLabel(currentProductKey)}</span>;
  }

  return (
    <ButtonDropdown
      ariaLabel="Switch product"
      items={products.map((product) => ({
        id: product.product_key,
        text: product.product_name,
      }))}
      onItemClick={({ detail }) => {
        navigate(productHref(detail.id as ProductKey));
      }}
      variant="normal"
    >
      {productLabel(currentProductKey)}
    </ButtonDropdown>
  );
}

export function AppShellLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { items } = useFlashbar();
  const {
    getProductRole,
    products,
    isAdmin,
    isClient,
    session,
    isSuperAdmin,
    selectedAssetId,
    setSelectedAssetId,
  } = useAuth();
  const [navigationOpen, setNavigationOpen] = useState(() => isDesktopNavigation());
  const [desktopNavigation, setDesktopNavigation] = useState(() => isDesktopNavigation());

  const isHRAdminRoute = session?.productKey === "HR_ADMIN" || location.pathname.startsWith("/hr-admin");
  const isAssetWorkspace = Boolean(matchPath("/assets/:assetId", location.pathname)) && !matchPath("/assets/new", location.pathname);
  const isEquipmentShowcase = location.pathname === "/equipment-showcase";
  const hrAdminRole = getProductRole("HR_ADMIN");
  const canManageHRUsers = Boolean(products.find((entry) => entry.product_key === "HR_ADMIN")?.manageable_user_roles.length);

  const assetsQuery = useQuery({
    queryKey: [isClient ? "client-assets" : "assets", "first"],
    queryFn: () => isClient ? listClientAssets(1, 1) : listAssets(1, 1),
    enabled: !isHRAdminRoute,
  });

  useEffect(() => {
    if (isHRAdminRoute) {
      return;
    }
    if (!selectedAssetId && assetsQuery.data && assetsQuery.data.data.length > 0) {
      setSelectedAssetId(assetsQuery.data.data[0].asset_id);
    }
  }, [assetsQuery.data, isHRAdminRoute, selectedAssetId, setSelectedAssetId]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const mediaQuery = window.matchMedia(DESKTOP_NAVIGATION_QUERY);
    const syncNavigationMode = () => {
      const nextDesktopNavigation = mediaQuery.matches;
      setDesktopNavigation(nextDesktopNavigation);
      setNavigationOpen(nextDesktopNavigation);
    };

    syncNavigationMode();
    mediaQuery.addEventListener("change", syncNavigationMode);
    return () => mediaQuery.removeEventListener("change", syncNavigationMode);
  }, []);

  const selectedAsset = useQuery({
    queryKey: isClient ? ["client-asset", selectedAssetId, "sidebar"] : ["asset", selectedAssetId],
    queryFn: async () => isClient ? (await getClientAsset(selectedAssetId!, false)).asset : getAsset(selectedAssetId!),
    enabled: Boolean(!isHRAdminRoute && selectedAssetId),
  });
  const firstAsset = assetsQuery.data?.data[0];
  const assetOption = (asset: Asset) => ({ label: `${asset.display_id} - ${asset.name}`, value: asset.asset_id });
  const currentAsset = firstAsset?.asset_id === selectedAssetId ? firstAsset : selectedAsset.data;

  const navigationGroups = useMemo<NavigationGroup[]>(() => {
    if (isHRAdminRoute) {
      const groups: NavigationGroup[] = [
        {
          label: "Overview",
          items: [{ href: "/hr-admin", text: "HR/Admin overview" }],
        },
        {
          label: "Subjects",
          items: [
            { href: "/hr-admin/persons", text: "Persons" },
            { href: "/hr-admin/vehicles", text: "Vehicles" },
            { href: "/hr-admin/companies", text: "Companies" },
          ],
        },
        {
          label: "Compliance",
          items: [{ href: "/hr-admin/records", text: "Records" }],
        },
      ];

      if (hrAdminRole === "ADMIN") {
        groups[2].items.push({ href: "/hr-admin/record-types", text: "Record types" });
        groups.push({
          label: "Operations",
          items: [
            ...(canManageHRUsers ? [{ href: "/hr-admin/users", text: "Users" }] : []),
            { href: "/hr-admin/reminder-policy", text: "Reminder policy" },
            { href: "/hr-admin/notification-config", text: "Notification config" },
            { href: "/hr-admin/scheduler", text: "Scheduler" },
          ],
        });
      }

      return groups;
    }

    if (isClient) {
      return [
        {
          label: "Overview",
          items: [{ href: "/client/assets", text: "My assets" }],
        },
      ];
    }

    const groups: NavigationGroup[] = [
      {
        label: "Overview",
        items: [
          { href: "/dashboard", text: "Dashboard" },
          { href: "/assets", text: "Diving Systems" },
          { href: "/equipment-showcase", text: "Equipment Showcase" },
        ],
      },
      {
        label: "Inspection and Maintenance",
        items: [
          { href: "/work-orders", text: "Work Orders" },
          { href: "/maintenance/plans", text: "Routine Maintenance Plans" },
          { href: "/maintenance/quarantine", text: "Quarantine Zone" },
          { href: "/maintenance/inventory", text: "Spare parts inventory" },
          { href: "/maintenance/usage", text: "Parts usage" },
        ],
      },
    ];

    if (isAdmin) {
      groups.push(
        {
          label: "Configuration",
          items: [
            { href: "/templates", text: "Templates" },
            { href: "/catalog", text: "Catalog" },
            ...(isSuperAdmin
              ? [{ href: "/scheduler", text: "Scheduler" }]
              : []),
          ],
        },
        {
          label: "Management",
          items: [
            { href: "/client-access", text: "Client Access" },
            { href: "/administration", text: "Administration" },
          ],
        }
      );
    }

    return groups;
  }, [canManageHRUsers, hrAdminRole, isAdmin, isClient, isHRAdminRoute, isSuperAdmin]);

  const activeHref = location.pathname === "/hr-admin/users"
    ? "/hr-admin/users"
    : location.pathname.startsWith("/hr-admin/persons")
    ? "/hr-admin/persons"
    : location.pathname.startsWith("/hr-admin/vehicles")
      ? "/hr-admin/vehicles"
      : location.pathname.startsWith("/hr-admin/companies")
        ? "/hr-admin/companies"
        : location.pathname.startsWith("/hr-admin/records")
          ? "/hr-admin/records"
          : location.pathname.startsWith("/hr-admin/record-types")
            ? "/hr-admin/record-types"
            : location.pathname.startsWith("/hr-admin/reminder-policy")
              ? "/hr-admin/reminder-policy"
              : location.pathname.startsWith("/hr-admin/notification-config")
                ? "/hr-admin/notification-config"
                : location.pathname.startsWith("/hr-admin/scheduler")
                  ? "/hr-admin/scheduler"
                  : location.pathname === "/hr-admin"
                    ? "/hr-admin"
                    : location.pathname.startsWith("/assets")
    ? "/assets"
    : location.pathname.startsWith("/client/assets")
      ? "/client/assets"
      : location.pathname.startsWith("/templates")
        ? "/templates"
        : location.pathname.startsWith("/catalog")
          ? "/catalog"
          : location.pathname.startsWith("/client-access")
            ? "/client-access"
            : location.pathname.startsWith("/scheduler")
              ? "/scheduler"
              : location.pathname.startsWith("/administration")
                ? "/administration"
                : (location.pathname.startsWith("/work-orders/") || location.pathname.startsWith("/maintenance/work-orders/") || location.pathname === "/maintenance")
                  ? "/work-orders"
                  : location.pathname;
  const sideNavigationItems = useMemo<SideNavigationProps.Item[]>(() => {
    const groups = navigationGroups.flatMap<SideNavigationProps.Item>((group) => {
      const links = group.items.map((item) => ({ type: "link" as const, ...item }));
      if (!isClient && group.label === "Overview") {
        return [...links, { type: "divider" }];
      }
      if (group.label === "Configuration" || group.label === "Management") {
        return [{
          type: "section",
          text: group.label,
          items: links,
          defaultExpanded: links.some(({ href }) => href === activeHref),
        }];
      }
      const section: SideNavigationProps.Item = { type: "section-group", title: group.label, items: links };
      if (isHRAdminRoute && (group.label === "Subjects" || (group.label === "Compliance" && hrAdminRole === "ADMIN"))) {
        return [section, { type: "divider" }];
      }
      return group.label === "Inspection and Maintenance"
        ? [{ ...section, title: "Inspection & maintenance" }, { type: "divider" }]
        : [section];
    });
    return groups;
  }, [activeHref, hrAdminRole, isClient, isHRAdminRoute, navigationGroups]);

  const hrSection = navigationGroups.flatMap(({ items }) => items).find(({ href }) => href === activeHref);
  const hrBreadcrumbs = [
    { href: "/hr-admin", text: "HR/Admin" },
    { href: activeHref, text: activeHref === "/hr-admin" ? "Overview" : activeHref === "/account" ? "Account" : hrSection?.text ?? "Page unavailable" },
    ...(location.pathname === trainingMatrixPath ? [{ href: trainingMatrixPath, text: "Training matrix" }] : []),
  ];

  return (
    <AppLayout
      ariaLabels={APP_LAYOUT_ARIA_LABELS}
      className="porto-layout"
      content={
        <div id="main-content" className={isHRAdminRoute ? "app-layout-content hr-product" : "app-layout-content"} tabIndex={-1}>
          {isHRAdminRoute && (
            <div className="hr-product__breadcrumbs">
              <BreadcrumbGroup ariaLabel="Breadcrumbs" items={hrBreadcrumbs} onFollow={(event) => {
                event.preventDefault();
                navigate(event.detail.href);
              }} />
            </div>
          )}
          <Outlet />
        </div>
      }
      disableContentPaddings={location.pathname === "/dashboard"}
      maxContentWidth={isAssetWorkspace || isEquipmentShowcase ? 1920 : undefined}
      navigationWidth={264}
      navigation={
        <div className={isHRAdminRoute ? "brand-sidebar brand-sidebar--hr" : "brand-sidebar"}>
          <SideNavigation
            activeHref={activeHref}
            className="brand-sidebar__side-navigation"
            items={sideNavigationItems}
            itemsControl={
              !isHRAdminRoute && !isEquipmentShowcase && !matchPath("/assets", location.pathname) && !matchPath("/assets/new", location.pathname) && !location.pathname.startsWith("/maintenance") && !location.pathname.startsWith("/work-orders") ? (
                <div className="brand-sidebar__asset">
                  <span className="brand-sidebar__asset-label">Current asset</span>
                  <PagedSelect label="Select asset" showSelectedDescription
                    queryKey={[isClient ? "client-assets" : "assets", "picker", isAssetWorkspace]}
                    load={(page, search) => isClient
                      ? listClientAssets(page, 20, { search })
                      : listAssets(page, 20, { search, scope: isAssetWorkspace ? "DIVING_SYSTEMS" : undefined })}
                    getOption={assetOption}
                    selected={currentAsset ? {
                      label: currentAsset.name,
                      description: currentAsset.display_id,
                      value: currentAsset.asset_id,
                    } : null}
                    onSelect={(option) => {
                      const nextAssetId = option?.value ?? null;
                      setSelectedAssetId(nextAssetId);

                      if (!nextAssetId) return;

                      if (isClient) {
                        navigate(`/client/assets/${nextAssetId}`);
                        return;
                      }

                      if (location.pathname.startsWith("/assets/") && !location.pathname.endsWith("/new")) {
                        navigate(`/assets/${nextAssetId}`);
                        return;
                      }

                      navigate("/dashboard");
                    }}
                  />
                </div>
              ) : undefined
            }
            onFollow={(event) => {
              event.preventDefault();
              navigate(event.detail.href);
              if (!desktopNavigation) setNavigationOpen(false);
            }}
          />
        </div>
      }
      navigationOpen={desktopNavigation ? true : navigationOpen}
      notifications={<Flashbar items={items} stackItems />}
      stickyNotifications
      toolsHide
      onNavigationChange={({ detail }) => {
        setNavigationOpen(desktopNavigation ? true : detail.open);
      }}
      headerSelector="#top-navigation"
    />
  );
}

export function AppChrome() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { clearAll } = useFlashbar();
  const { isClient, logout, products, session } = useAuth();
  const currentProductKey: ProductKey = session?.productKey ?? (location.pathname.startsWith("/hr-admin") ? "HR_ADMIN" : "AMS");
  const productHomeHref = isClient ? "/client/assets" : productHref(currentProductKey);
  const fullName = `${session?.firstName || ""} ${session?.lastName || ""}`.trim();
  const profileName = fullName || fallbackName(session?.role);
  const profileRole = roleDisplayName(session?.role);
  const initials = initialsForName(profileName);

  const logoutMutation = useMutation({
    mutationFn: logoutRequest,
    onSettled: () => {
      queryClient.clear();
      clearAll();
      logout();
      navigate("/login", { replace: true });
    },
  });

  return (
    <div className="porto-shell">
      <header id="top-navigation">
        <a className="porto-skip-link" href="#main-content">Skip to main content</a>
        <Link className="porto-home" to={productHomeHref}>
          <img alt="Porto Marine Services" width="208" height="45" src="/porto-marine-logo.svg" />
        </Link>
        <div className="product-switcher">
          <ProductSwitcher currentProductKey={currentProductKey} isClient={isClient} products={products} />
        </div>
        <div className="porto-account">
          <span className="porto-account__avatar" aria-hidden="true">{initials}</span>
          <ButtonDropdown
            ariaLabel={`Account, ${profileName}, ${profileRole}`}
            loading={logoutMutation.isPending}
            items={[{ id: "account", text: "Account", href: "/account" }, { id: "sign-out", text: "Sign out" }]}
            onItemFollow={(event) => {
              event.preventDefault();
              navigate("/account");
            }}
            onItemClick={({ detail }) => {
              if (detail.id === "sign-out") logoutMutation.mutate();
            }}
          >
            <span className="porto-account__name">{profileName}</span>
            <span className="porto-account__mobile">{initials}</span>
          </ButtonDropdown>
        </div>
      </header>
      <AppShellLayout />
    </div>
  );
}
