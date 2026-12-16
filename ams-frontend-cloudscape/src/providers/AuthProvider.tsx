import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type PropsWithChildren,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getSession, logoutRequest } from "../lib/api/ams";
import { configureApiClient } from "../lib/api/client";
import { SESSION_END_REASON, sessionFromLoginResponse } from "./auth-session";
import { AuthContext, type AuthContextValue } from "./auth-context";
import type { AuthSession, ProductAccess, ProductKey, ProductRole } from "../types/ams";

const ASSET_STORAGE_KEY = "ams-cloudscape-selected-asset";
const LOGOUT_BROADCAST_KEY = "ams-cloudscape-logout";
const SESSION_EXPIRY_GRACE_MS = 5000;
const GUEST_PATHS = new Set([
  "/login",
  "/forgot-password",
  "/reset-password",
]);
const EMPTY_PRODUCTS: ProductAccess[] = [];

function productsForSession(session: AuthSession | null): ProductAccess[] {
	if (!session) return EMPTY_PRODUCTS;
	if (session.role === "SUPER_ADMIN") {
		return [
			{ product_key: "AMS", product_name: "Asset Management", product_role: "ADMIN", status: "ACTIVE" },
			{ product_key: "HR_ADMIN", product_name: "HR/Admin", product_role: "ADMIN", status: "ACTIVE" },
		];
	}
	if (!session.productKey) return EMPTY_PRODUCTS;
	return [{
		product_key: session.productKey,
		product_name: session.productKey === "HR_ADMIN" ? "HR/Admin" : "Asset Management",
		product_role: session.role,
		status: "ACTIVE",
	}];
}

function readStoredAsset(): string | null {
	return sessionStorage.getItem(ASSET_STORAGE_KEY);
}

export function AuthProvider({ children }: PropsWithChildren) {
	const [session, setSession] = useState<AuthSession | null>(null);
	const queryClient = useQueryClient();
	const sessionRef = useRef<AuthSession | null>(null);
	const refreshInFlight = useRef(false);
	const [isSessionLoading, setIsSessionLoading] = useState(true);
	const sessionVersion = useRef(0);
	const expiryLogoutInFlight = useRef(false);
	const [selectedAssetId, setSelectedAssetIdState] = useState<string | null>(() =>
		readStoredAsset()
	);

	const clearSession = useCallback(() => {
		sessionVersion.current += 1;
		sessionRef.current = null;
		setSession(null);
		queryClient.clear();
		sessionStorage.removeItem(ASSET_STORAGE_KEY);
		setSelectedAssetIdState(null);
	}, [queryClient]);

	const establishSession = useCallback((nextSession: AuthSession | null) => {
		sessionVersion.current += 1;
		const previous = sessionRef.current;
		sessionRef.current = nextSession;
		if (previous && (previous.userId !== nextSession?.userId ||
				previous.productKey !== nextSession?.productKey || previous.role !== nextSession?.role)) {
			queryClient.clear();
		}
		setSession(nextSession);
	}, [queryClient]);

	const login = useCallback(
		(nextSession: AuthSession) => {
			establishSession(nextSession);
		},
		[establishSession]
	);

	const logout = useCallback(() => {
		clearSession();
		localStorage.setItem(LOGOUT_BROADCAST_KEY, JSON.stringify({ at: Date.now() }));
	}, [clearSession]);

	const redirectToLogin = useCallback(() => {
		if (!GUEST_PATHS.has(window.location.pathname)) {
			window.location.replace("/login");
		}
	}, []);

	const expireSession = useCallback(() => {
		if (expiryLogoutInFlight.current) {
			return;
		}

		expiryLogoutInFlight.current = true;
		void logoutRequest()
			.catch(() => undefined)
			.finally(() => {
				clearSession();
				localStorage.setItem(LOGOUT_BROADCAST_KEY, JSON.stringify({ at: Date.now() }));
				redirectToLogin();
				expiryLogoutInFlight.current = false;
			});
	}, [clearSession, redirectToLogin]);

  const setSelectedAssetId = useCallback((assetId: string | null) => {
    setSelectedAssetIdState(assetId);
    if (assetId) {
      sessionStorage.setItem(ASSET_STORAGE_KEY, assetId);
      return;
    }
    sessionStorage.removeItem(ASSET_STORAGE_KEY);
  }, []);

	const refreshSession = useCallback(() => {
		if (!sessionRef.current || refreshInFlight.current) return;
		refreshInFlight.current = true;
		const requestVersion = sessionVersion.current;
		void getSession()
			.then((response) => {
				if (sessionVersion.current === requestVersion) {
					establishSession(sessionFromLoginResponse(response));
				}
			})
			.catch(() => undefined)
			.finally(() => { refreshInFlight.current = false; });
	}, [establishSession]);

	useEffect(() => {
		configureApiClient({
			onUnauthorized: (reason) => {
				if (reason) {
					clearSession();
					sessionStorage.setItem(SESSION_END_REASON, reason);
					localStorage.setItem(LOGOUT_BROADCAST_KEY, JSON.stringify({ at: Date.now(), reason }));
				} else {
					logout();
				}
				redirectToLogin();
			},
			onPermissionDenied: refreshSession,
		});
		window.addEventListener("focus", refreshSession);
		window.addEventListener("pageshow", refreshSession);
		return () => {
			window.removeEventListener("focus", refreshSession);
			window.removeEventListener("pageshow", refreshSession);
		};
	}, [clearSession, logout, redirectToLogin, refreshSession]);

	useEffect(() => {
		if (!session) {
			return;
		}

		const expiresAtMs = Date.parse(session.expiresAt);
		if (!Number.isFinite(expiresAtMs)) {
			const timer = window.setTimeout(expireSession, 0);
			return () => window.clearTimeout(timer);
		}

		const shouldExpireAtMs = expiresAtMs - SESSION_EXPIRY_GRACE_MS;
		const expireIfNeeded = () => {
			if (Date.now() >= shouldExpireAtMs) {
				expireSession();
			}
		};

		const timer = window.setTimeout(
			expireSession,
			Math.max(shouldExpireAtMs - Date.now(), 0)
		);
		const handleVisibilityChange = () => {
			if (document.visibilityState === "visible") {
				expireIfNeeded();
			}
		};

		window.addEventListener("focus", expireIfNeeded);
		window.addEventListener("pageshow", expireIfNeeded);
		document.addEventListener("visibilitychange", handleVisibilityChange);

		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("focus", expireIfNeeded);
			window.removeEventListener("pageshow", expireIfNeeded);
			document.removeEventListener("visibilitychange", handleVisibilityChange);
		};
	}, [expireSession, session]);

	useEffect(() => {
		let cancelled = false;
		const requestVersion = sessionVersion.current;

		getSession()
			.then((response) => {
				if (!cancelled && sessionVersion.current === requestVersion) {
					establishSession(sessionFromLoginResponse(response));
				}
			})
			.catch(() => {
				if (!cancelled && sessionVersion.current === requestVersion) {
					clearSession();
				}
			})
			.finally(() => {
				if (!cancelled) {
					setIsSessionLoading(false);
				}
			});

		return () => {
			cancelled = true;
		};
	}, [clearSession, establishSession]);

	useEffect(() => {
		const handleStorage = (event: StorageEvent) => {
			if (event.key === LOGOUT_BROADCAST_KEY && event.newValue) {
				const message: { reason?: string } = JSON.parse(event.newValue);
				if (message.reason) sessionStorage.setItem(SESSION_END_REASON, message.reason);
				clearSession();
				redirectToLogin();
			}
		};

		window.addEventListener("storage", handleStorage);
		return () => window.removeEventListener("storage", handleStorage);
	}, [clearSession, redirectToLogin]);

	const products = useMemo(() => productsForSession(session), [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      products,
      selectedAssetId,
      isAdmin: session?.role === "SUPER_ADMIN" || (session?.productKey === "AMS" && session.role === "ADMIN"),
      isSuperAdmin: session?.role === "SUPER_ADMIN",
			isClient: session?.role === "CLIENT",
			isAuthenticated: Boolean(session),
			isSessionLoading,
			getProductRole: (productKey: ProductKey) =>
				products.find((product) => product.product_key === productKey)?.product_role ?? null,
			hasProductAccess: (productKey: ProductKey, roles?: ProductRole[]) => {
				const productRole =
					products.find((product) => product.product_key === productKey)?.product_role ?? null;
				if (!productRole) {
					return false;
				}
				return !roles || roles.includes(productRole);
			},
			login,
			logout,
			setSelectedAssetId,
		}),
		[isSessionLoading, login, logout, products, selectedAssetId, session, setSelectedAssetId]
	);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
