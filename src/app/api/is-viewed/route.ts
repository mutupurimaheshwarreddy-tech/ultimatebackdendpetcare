import { NextResponse } from "next/server";
import { findViewState } from "@/lib/websites";

export const dynamic = "force-dynamic";

/**
 * Has this lead opened their website?
 *
 *   POST /api/is-viewed   {"slug": "4paws-pet"}        (or {"email": "jenny@4pawspetcare.com"})
 *   GET  /api/is-viewed?slug=4paws-pet
 *   Add ?format=text to get a bare `true` / `false` body instead of JSON.
 *
 * JSON response: { viewed: boolean, found: boolean, viewCount: number, lastViewedAt: string | null }
 * An unknown slug/email is not an error: it returns viewed:false, found:false.
 */
async function respond(req: Request, body: Record<string, unknown> = {}) {
  const secret = process.env.API_SECRET; // optional: set it, then send header x-api-key
  if (secret && req.headers.get("x-api-key") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = new URL(req.url).searchParams;
  const pick = (k: string) => String(body[k] ?? q.get(k) ?? "").trim();
  const slug = pick("slug");
  const email = pick("email");

  if (!slug && !email) {
    return NextResponse.json({ error: "Send a slug or an email" }, { status: 400 });
  }

  try {
    const result = await findViewState(slug, email);
    if (q.get("format") === "text") {
      return new Response(String(result.viewed), { headers: { "content-type": "text/plain" } });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("is-viewed error:", error);
    return NextResponse.json({ error: "Lookup failed" }, { status: 500 });
  }
}

export const GET = (req: Request) => respond(req);

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return respond(req, body && typeof body === "object" ? body : {});
}