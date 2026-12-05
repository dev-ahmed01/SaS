import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { backendOrigin } from "./admin-backend";

/** Every module view is server-gated. Merely possessing a cookie does not grant access. */
export async function requireAdminSession(adminOnly = false): Promise<string> {
  const token = (await cookies()).get("sas_session")?.value;
  const backend = backendOrigin();
  if (!token || !backend) redirect("/login");
  let authenticated = false;
  let role: string | undefined;
  try {
    const response = await fetch(backend + "/v1/auth/session", {
      method: "GET",
      headers: { Cookie: "sas_session=" + encodeURIComponent(token) },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    authenticated = response.ok;
    if (authenticated) role = (await response.json()).role;
  } catch {
    authenticated = false;
  }
  if (!authenticated) redirect("/login");
  if (adminOnly && role !== "owner") redirect("/dashboard");
  return role ?? "viewer";
}
