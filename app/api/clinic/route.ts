import type { Clinic } from "../../../lib/model";
import {
  issue,
  login,
  logout,
  maxAge,
  publicUser,
  register,
  reset,
  signedIn,
  updateProfile,
} from "../../../lib/server/accounts";
import { body, check, ClinicFailure } from "../../../lib/server/input";
import { records, savePatient, saveSession } from "../../../lib/server/records";
import { updateProtocols } from "../../../lib/server/protocols";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const empty: Clinic = { user: null, patients: [], sessions: [] };

async function handle(request: Request) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    Vary: "Cookie",
  });
  try {
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? url.host;
    const secure =
      request.headers.get("x-forwarded-proto") === "https" ||
      url.protocol === "https:";
    const origin = (secure ? "https://" : "http://") + host;
    const source = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if (!secure && process.env.NODE_ENV === "production") {
      check(
        /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host),
        "forbidden",
        403,
      );
    }
    check(!site || site === "same-origin" || site === "none", "forbidden", 403);
    const hiddenOrigin = !source || source === "null";
    check(
      source === origin ||
        (hiddenOrigin && (request.method === "GET" || site === "same-origin")),
      "forbidden",
      403,
    );
    const name = secure ? "__Host-mada" : "mada-local";
    const cookie = request.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((s) => s.startsWith(name + "="));
    const token = cookie?.slice(name.length + 1) ?? "";
    const setToken = (value: string) => {
      const options = `Path=/; HttpOnly; SameSite=Strict; Max-Age=${value ? maxAge : 0}`;
      headers.set(
        "Set-Cookie",
        `${name}=${value}; ${options}${secure ? "; Secure" : ""}`,
      );
    };
    const fields = request.method === "POST" ? await body(request) : null;
    // The cookie remains the only credential. If another tab switched it,
    // reject a pending write from the old account before dispatching it.
    const expected = request.headers.get("X-Mada-Account");
    const checked = expected ? await signedIn(token) : undefined;
    if (expected) check(checked?.id === expected, "expired", 401);
    if (fields?.action === "logout") {
      await logout(token);
      setToken("");
      return Response.json(empty, { headers });
    }

    let account: Parameters<typeof publicUser>[0] | undefined;
    let recoveryCode: string | undefined;
    if (
      fields?.action === "register" ||
      fields?.action === "reset" ||
      fields?.action === "login"
    ) {
      if (fields.action === "login") account = await login(fields);
      else
        ({ account, recoveryCode } = await (
          fields.action === "register" ? register : reset
        )(fields));
      await logout(token);
      setToken(await issue(account));
    } else {
      account = checked ?? (await signedIn(token));
      if (!account && !fields) return Response.json(empty, { headers });
      check(account, "expired", 401);
      if (fields?.action === "patient") await savePatient(account.id, fields);
      else if (
        fields?.action === "protocol" ||
        fields?.action === "removeProtocol"
      )
        await updateProtocols(account.id, fields);
      else if (fields?.action === "session")
        await saveSession(account.id, fields);
      else if (fields?.action === "profile") {
        const updated = await updateProfile(account, fields);
        if (updated.revision !== account.revision)
          setToken(await issue(updated));
        account = updated;
      } else check(!fields);
    }
    const data: Clinic = {
      ...(await records(account.id)),
      user: publicUser(account),
      recoveryCode,
    };
    return Response.json(data, { headers });
  } catch (error) {
    const failure =
      error instanceof ClinicFailure ? error : new ClinicFailure("server", 500);
    return Response.json(
      { error: failure.code },
      { status: failure.status, headers },
    );
  }
}

export { handle as GET, handle as POST };
