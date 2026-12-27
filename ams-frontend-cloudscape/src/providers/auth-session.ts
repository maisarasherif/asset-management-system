import type { AuthSession, LoginResponse } from "../types/ams";

export function sessionFromLoginResponse(response: LoginResponse): AuthSession {
	return {
		productKey: response.product_key,
		products: response.products ?? [],
		userId: response.user_id,
		firstName: response.first_name,
		lastName: response.last_name,
		email: response.email,
		role: response.role,
		status: response.status || "ACTIVE",
		expiresAt: response.expires_at,
		canManageUserPasswords: Boolean(response.can_manage_user_passwords),
	};
}


export function sessionHome(session: AuthSession | null) {
	if (session?.productKey === "HR_ADMIN") return "/hr-admin";
	if (session?.role === "CLIENT") return "/client/assets";
	return "/dashboard";
}

export const SESSION_END_REASON = "ams-cloudscape-session-end-reason";
