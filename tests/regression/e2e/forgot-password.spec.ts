import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from "@playwright/test";
import { createDecipheriv } from "node:crypto";
import { execFileSync } from "node:child_process";

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8080/v1";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD;
const DATABASE_URL = process.env.PLAYWRIGHT_DATABASE_URL || process.env.DATABASE_URL;
const RESET_EMAIL_JOB_ENCRYPTION_KEY = process.env.RESET_EMAIL_JOB_ENCRYPTION_KEY;

type LoginResponse = {
  token?: string;
  role?: "SUPER_ADMIN" | "ADMIN" | "USER" | "CLIENT";
};

type CreatedUser = {
  user_id: string;
  email: string;
  role: string;
};

type PasswordResetJobArgs = {
  to_address: string;
  subject: string;
  template_key: string;
  payload_encrypted: string;
  payload_nonce: string;
};

type PasswordResetPayload = {
  reset_url: string;
  expires_minutes: number;
};

const genericForgotPasswordMessage =
  "If that address is in our system, you'll receive an email shortly.";

async function loginApi(request: APIRequestContext, email: string, password: string) {
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { email, password },
  });
  expect(response.status()).toBe(200);
  const session = (await response.json()) as LoginResponse;
  expect(session.token).toBeTruthy();
  return session;
}

async function createUser(
  request: APIRequestContext,
  token: string,
  user: {
    first_name: string;
    last_name: string;
    email: string;
    password: string;
    role: "SUPER_ADMIN" | "ADMIN" | "USER" | "CLIENT";
  }
) {
  const response = await request.post(`${API_BASE_URL}/user`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      ...user,
      status: "ACTIVE",
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as CreatedUser;
}

async function deleteUserIfPresent(request: APIRequestContext, token: string, userId?: string) {
  if (!userId) {
    return;
  }

  const response = await request.delete(`${API_BASE_URL}/user/${userId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect([200, 404]).toContain(response.status());
}

async function loginStaff(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

function sqlLiteral(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

function queryPasswordResetJobArgs(email: string) {
  if (!DATABASE_URL) {
    throw new Error("DATABASE_URL is required to query River job args.");
  }

  const sql = `
    SELECT args::text
    FROM river_job
    WHERE kind = 'password_reset_email'
      AND args->>'to_address' = ${sqlLiteral(email)}
    ORDER BY id DESC
    LIMIT 1;
  `;

  return execFileSync("psql", [DATABASE_URL, "-t", "-A", "-c", sql], {
    encoding: "utf8",
  }).trim();
}

async function waitForPasswordResetJobArgs(email: string) {
  const deadline = Date.now() + 20_000;
  let lastError: unknown;

  while (Date.now() < deadline) {
    try {
      const raw = queryPasswordResetJobArgs(email);
      if (raw) {
        return JSON.parse(raw) as PasswordResetJobArgs;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for River reset job args. Last error: ${String(lastError)}`);
}

function decryptResetPayload(args: PasswordResetJobArgs) {
  if (!RESET_EMAIL_JOB_ENCRYPTION_KEY) {
    throw new Error("RESET_EMAIL_JOB_ENCRYPTION_KEY is required to decrypt River job args.");
  }

  const key = Buffer.from(RESET_EMAIL_JOB_ENCRYPTION_KEY, "base64");
  const nonce = Buffer.from(args.payload_nonce, "base64");
  const encrypted = Buffer.from(args.payload_encrypted, "base64");
  const authTag = encrypted.subarray(encrypted.length - 16);
  const ciphertext = encrypted.subarray(0, encrypted.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8")) as PasswordResetPayload;
}

test.describe("forgot-password public flow", () => {
  test("login links to forgot password and reset page stays public", async ({ page }) => {
    await page.goto("/login");

    await expect(page.getByRole("link", { name: "Forgot password?" })).toBeVisible();
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();

    await page.goto("/reset-password?token=fake-token");
    await expect(page).toHaveURL(/\/reset-password\?token=fake-token$/);
    await expect(page.getByRole("heading", { name: "Reset link unavailable" })).toBeVisible();
    await expect(page.getByText("This link is invalid or has expired.")).toBeVisible();
    await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Request a new link" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to login" })).toHaveCount(0);
  });

  test("unknown forgot-password email receives generic success copy", async ({ page }) => {
    await page.goto("/forgot-password");

    await page.getByLabel("Email").fill(`unknown-${Date.now()}@example.com`);
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(page.getByText(genericForgotPasswordMessage)).toBeVisible();
  });
});

test.describe("forgot-password API and reset semantics", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD to run live forgot-password tests."
  );

  test("known and unknown forgot-password requests return identical generic responses", async () => {
    const api = await playwrightRequest.newContext();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let superAdminToken = "";
    let user: CreatedUser | undefined;

    try {
      const superAdminSession = await loginApi(api, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      superAdminToken = superAdminSession.token!;

      user = await createUser(api, superAdminToken, {
        first_name: "Forgot",
        last_name: "Known",
        email: `forgot-known-${suffix}@example.com`,
        password: `Initial-${suffix}-Password123!`,
        role: "USER",
      });

      const known = await api.post(`${API_BASE_URL}/forgot-password`, {
        data: { email: user.email },
      });
      expect(known.status()).toBe(200);
      await expect(known.json()).resolves.toMatchObject({
        message: genericForgotPasswordMessage,
      });

      const unknown = await api.post(`${API_BASE_URL}/forgot-password`, {
        data: { email: `forgot-unknown-${suffix}@example.com` },
      });
      expect(unknown.status()).toBe(200);
      await expect(unknown.json()).resolves.toMatchObject({
        message: genericForgotPasswordMessage,
      });
    } finally {
      if (superAdminToken) {
        await deleteUserIfPresent(api, superAdminToken, user?.user_id);
      }
      await api.dispose();
    }
  });

  test("mixed-case email recovery updates the password and revokes the old session", async ({ page }) => {
    test.skip(
      !DATABASE_URL || !RESET_EMAIL_JOB_ENCRYPTION_KEY,
      "Set PLAYWRIGHT_DATABASE_URL/DATABASE_URL and RESET_EMAIL_JOB_ENCRYPTION_KEY to run the full reset flow."
    );

    const api = await playwrightRequest.newContext();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let superAdminToken = "";
    let user: CreatedUser | undefined;

    try {
      const superAdminSession = await loginApi(api, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      superAdminToken = superAdminSession.token!;
      const oldPassword = `Initial-${suffix}-Password123!`;
      const newPassword = `Changed-${suffix}-Password123!`;

      user = await createUser(api, superAdminToken, {
        first_name: "Forgot",
        last_name: "Reset",
        email: `Forgot-Reset-${suffix}@Example.com`,
        password: oldPassword,
        role: "USER",
      });

      const emailVariant = user.email.toLowerCase();
      const userLogin = await api.post(`${API_BASE_URL}/login`, {
        data: { email: emailVariant, password: oldPassword },
      });
      expect(userLogin.status()).toBe(200);
      const userSession = (await userLogin.json()) as LoginResponse;
      expect(userSession.token).toBeTruthy();

      await page.goto("/forgot-password");
      await page.getByLabel("Email").fill(emailVariant);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByText(genericForgotPasswordMessage)).toBeVisible();

      const args = await waitForPasswordResetJobArgs(user.email);
      expect(args.to_address).toBe(user.email);
      expect(args.payload_encrypted).toBeTruthy();
      expect(JSON.stringify(args)).not.toContain("/reset-password?token=");

      const payload = decryptResetPayload(args);
      expect(payload.expires_minutes).toBe(15);
      const resetURL = new URL(payload.reset_url);
      const rawToken = resetURL.searchParams.get("token");
      expect(rawToken).toBeTruthy();

      await page.goto(resetURL.pathname + resetURL.search);
      await page.getByLabel("New password", { exact: true }).fill(newPassword);
      await page.getByLabel("Confirm new password", { exact: true }).fill(newPassword);
      await page.getByRole("button", { name: "Reset password" }).click();
      await expect(page).toHaveURL(/\/login$/);

      const oldPasswordLogin = await api.post(`${API_BASE_URL}/login`, {
        data: { email: user.email, password: oldPassword },
      });
      expect(oldPasswordLogin.status()).toBe(401);

      await loginStaff(page, emailVariant, newPassword);
      await expect(page).toHaveURL(/\/dashboard$/);

      const oldSession = await api.get(`${API_BASE_URL}/session`, {
        headers: { Authorization: `Bearer ${userSession.token}` },
      });
      expect(oldSession.status()).toBe(401);

      const reuseToken = await api.post(`${API_BASE_URL}/reset-password`, {
        data: { token: rawToken, new_password: `${newPassword}Again` },
      });
      expect(reuseToken.status()).toBe(400);
      await expect(reuseToken.json()).resolves.toMatchObject({
        error: "This link is invalid or has expired.",
      });
    } finally {
      if (superAdminToken) {
        await deleteUserIfPresent(api, superAdminToken, user?.user_id);
      }
      await api.dispose();
    }
  });

  test("an emailed reset link stops working after an administrator corrects the email", async ({ page }) => {
    test.skip(!DATABASE_URL || !RESET_EMAIL_JOB_ENCRYPTION_KEY, "Reset job inspection requires the isolated database and encryption key.");
    const api = await playwrightRequest.newContext();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const oldEmail = `p5-before-${suffix}@example.com`;
    const email = `p5-after-${suffix}@example.com`;
    const initialPassword = `Initial-${suffix}-Password123!`;
    const nextPassword = `Recovered-${suffix}-Password123!`;
    let adminToken = "";
    let user: CreatedUser | undefined;

    async function requestLink(address: string) {
      const response = await api.post(`${API_BASE_URL}/forgot-password`, { data: { email: address } });
      expect(response.status()).toBe(200);
      const payload = decryptResetPayload(await waitForPasswordResetJobArgs(address));
      const link = new URL(payload.reset_url);
      return link.pathname + link.search;
    }

    async function submitReset() {
      await page.getByLabel("New password", { exact: true }).fill(nextPassword);
      await page.getByLabel("Confirm new password", { exact: true }).fill(nextPassword);
      await page.getByRole("button", { name: "Reset password" }).click();
    }

    try {
      adminToken = (await loginApi(api, ADMIN_EMAIL!, ADMIN_PASSWORD!)).token!;
      user = await createUser(api, adminToken, {
        first_name: "Recovery", last_name: "Account", email: oldEmail, password: initialPassword, role: "USER",
      });
      const member = await loginApi(api, oldEmail, initialPassword);
      const oldLink = await requestLink(oldEmail);
      await page.goto(oldLink);
      await page.getByLabel("New password", { exact: true }).fill("short");
      await expect(page.getByText("New password must be at least 12 characters.")).toBeVisible();
      await page.getByLabel("New password", { exact: true }).fill(nextPassword);
      await page.getByLabel("Confirm new password", { exact: true }).fill("DifferentResetPassword123!");
      await expect(page.getByText("Password confirmation does not match.")).toBeVisible();
      const changed = await api.patch(`${API_BASE_URL}/user/${user.user_id}`, {
        headers: { Authorization: `Bearer ${adminToken}` }, data: { email },
      });
      expect(changed.status()).toBe(200);
      const oldSession = await api.get(`${API_BASE_URL}/session`, {
        headers: { Authorization: `Bearer ${member.token}` },
      });
      expect(oldSession.status()).toBe(401);

      await submitReset();
      await expect(page.getByRole("heading", { name: "Reset link unavailable" })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { name: "Reset link unavailable" })).toBeVisible();
      await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
      await page.goto(await requestLink(email));
      await submitReset();
      await expect(page).toHaveURL(/\/login$/);
      await loginStaff(page, email, nextPassword);
      await expect(page).toHaveURL(/\/dashboard$/);
    } finally {
      if (adminToken) await deleteUserIfPresent(api, adminToken, user?.user_id);
      await api.dispose();
    }
  });
});

test.describe("forgot-password operational visibility", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD to run jobs access tests."
  );

  test("Super Admin sees Background jobs and can load River UI", async ({ page }) => {
    await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/administration");
    await expect(page.getByRole("button", { name: "Background jobs" })).toBeVisible();

    await page.goto(`${API_BASE_URL}/admin/jobs`);
    await expect(page).toHaveTitle(/River/);
    await expect(page.getByText("Jobs").first()).toBeVisible();
  });

  test("regular Admin cannot access River jobs", async ({ page }) => {
    const api = await playwrightRequest.newContext();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let superAdminToken = "";
    let admin: CreatedUser | undefined;

    try {
      const superAdminSession = await loginApi(api, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      superAdminToken = superAdminSession.token!;
      const adminPassword = `Admin-${suffix}-Password123!`;

      admin = await createUser(api, superAdminToken, {
        first_name: "Jobs",
        last_name: "Admin",
        email: `jobs-admin-${suffix}@example.com`,
        password: adminPassword,
        role: "ADMIN",
      });

      const adminSession = await loginApi(api, admin.email, adminPassword);
      expect(adminSession.role).toBe("ADMIN");

      const directJobs = await api.get(`${API_BASE_URL}/admin/jobs`, {
        headers: { Authorization: `Bearer ${adminSession.token}` },
      });
      expect(directJobs.status()).toBe(403);

      await loginStaff(page, admin.email, adminPassword);
      await expect(page).toHaveURL(/\/dashboard$/);
      await page.goto("/administration");
      await expect(page.getByRole("button", { name: "Background jobs" })).toHaveCount(0);
    } finally {
      if (superAdminToken) {
        await deleteUserIfPresent(api, superAdminToken, admin?.user_id);
      }
      await api.dispose();
    }
  });
});
