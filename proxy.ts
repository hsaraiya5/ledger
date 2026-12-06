import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO } from "@/lib/demo/mode";

// The cron endpoint checks its own secret.
const PUBLIC_PATHS = ["/login", "/auth/callback", "/api/cron"];

export async function proxy(request: NextRequest) {
  if (DEMO) return request.nextUrl.pathname.startsWith("/login") ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // getClaims verifies the token signature and refreshes the session when needed.
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email;
  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));

  // With ALLOWED_EMAIL unset nobody gets in (rather than undefined === undefined letting everyone in).
  if (!isPublic && (!process.env.ALLOWED_EMAIL || email !== process.env.ALLOWED_EMAIL)) {
    return withCookies(NextResponse.redirect(new URL("/login", request.url)), response);
  }

  // Signed in by email but not past the authenticator code yet: only the code page and sign-out.
  const passedCode = data?.claims?.aal === "aal2";
  const codePage = request.nextUrl.pathname.startsWith("/mfa");
  if (!isPublic && !passedCode && !codePage && !request.nextUrl.pathname.startsWith("/auth/signout")) {
    return withCookies(NextResponse.redirect(new URL("/mfa", request.url)), response);
  }
  if (passedCode && codePage) return withCookies(NextResponse.redirect(new URL("/", request.url)), response);

  return response;
}

/** A redirect that keeps the refreshed session cookies (and their no-cache headers). */
function withCookies(redirect: NextResponse, response: NextResponse) {
  response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = response.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
