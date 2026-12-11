import { NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

const PUBLIC_PATHS = new Set([
  "/login",
  "/favicon.ico",
  "/favicon.svg",
  // Home Screen and install assets. Safari and the manifest fetch these with
  // no session; a login redirect would be what gets saved as the icon.
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
]);

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    PUBLIC_PATHS.has(pathname) ||
    // Invite links are opened by not-yet-registered members.
    pathname === "/onboarding" ||
    // Someone with no invite asks to join; an admin decides. The one-tap page
    // behind the admin's email is gated by its own unguessable token.
    pathname === "/request-access" ||
    // What LAURUS keeps about people: readable by anyone, and linked from the Google sign-in screen.
    pathname === "/privacy" ||
    pathname.startsWith("/richiesta/") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/icon") ||
    // Safari also probes sized and "precomposed" touch icons on its own.
    // A missing size should 404, not bounce through the login page.
    pathname.startsWith("/apple-touch-icon") ||
    pathname.startsWith("/_next") ||
    // Twilio posts inbound WhatsApp messages here — no browser session. The
    // route itself validates/limits what it exposes (public catalogue data).
    pathname === "/api/whatsapp/webhook" ||
    // Vercel Cron calls this; the route checks CRON_SECRET itself.
    pathname === "/api/cron/notify" ||
    // The live-sync workflow posts here after each tick; CRON_SECRET-gated.
    pathname === "/api/alerts/vl" ||
    // Resend posts received mail here — no browser session. The route checks
    // the Svix signature on the raw body and rejects anything else.
    pathname === "/api/inbound"
  ) {
    return NextResponse.next();
  }

  const { response, supabase, user } = await updateSession(req);

  if (!user) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Gate admin/whip pages and enforce mandatory onboarding in one profile read.
  const needsProfile = pathname.startsWith("/admin") || pathname.startsWith("/whip") || !pathname.startsWith("/api/");
  if (needsProfile) {
    const { data: profile } = await supabase
      .from("users")
      .select("role, onboarded_at")
      .eq("id", user.id)
      .single();

    if (pathname.startsWith("/admin") && profile?.role !== "admin") {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url);
    }

    // The whip cruscotto is open to whips and admins.
    if (pathname.startsWith("/whip") && profile?.role !== "whip" && profile?.role !== "admin") {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url);
    }

    // First access: send the member through onboarding before anything else.
    if (profile && !profile.onboarded_at && pathname !== "/onboarding") {
      const url = req.nextUrl.clone();
      url.pathname = "/onboarding";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
