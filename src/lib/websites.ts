import { db } from "@/lib/firebase";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { unstable_cache } from "next/cache";

type Raw = Record<string, any>;

export type Lead = {
  id: string;
  slug: string;
  name: string;
  email: string;
  category: string;
  template: string;
  provider: string;
  viewed: boolean;
  viewCount: number;
  lastViewedAt: string | null; // ISO string
};

export type Group = { key: string; total: number; viewed: number; views: number; rate: number };

/** Firestore Timestamp | ISO string | Date -> ISO string */
export const iso = (v: any): string | null => {
  const d = v?.toDate ? v.toDate() : v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

export const isViewedDoc = (d: Raw) => d.clientViewed === true || Number(d.viewCount) > 0;

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/* ------------------------------------------------------------------ */
/* Dashboard data                                                      */
/* ------------------------------------------------------------------ */

async function loadLeads(): Promise<Lead[]> {
  const snap = await getDocs(collection(db, "websites"));
  const docs = new Map<string, Raw>(snap.docs.map((d) => [d.id, d.data()] as [string, Raw]));

  // Lead docs (keyed by email) point to the live site doc through `websiteSlug`.
  // Merge them so one business is one row, with the views from the site doc.
  const siteOf = (id: string, x: Raw): string | null =>
    x.websiteSlug && x.websiteSlug !== id && docs.has(x.websiteSlug) ? x.websiteSlug : null;

  const merged = new Set<string>();
  docs.forEach((x, id) => {
    const s = siteOf(id, x);
    if (s) merged.add(s);
  });

  const leads: Lead[] = [];
  docs.forEach((x, id) => {
    if (merged.has(id)) return;
    const siteId = siteOf(id, x);
    const s: Raw = siteId ? docs.get(siteId)! : x;

    leads.push({
      id,
      slug: siteId ?? x.websiteSlug ?? id,
      name: x.Name || s.clientName || x.clientName || id,
      email: x.FinalEmail || x.Email || x.ownerEmail || s.ownerEmail || (id.includes("@") ? id : ""),
      category: String(x.Category || "").split(";")[0].trim() || "Unknown",
      template: s.template || x.template || "Unknown",
      provider: x.emailprovider || "unknown",
      viewed: isViewedDoc(s) || isViewedDoc(x),
      viewCount: Math.max(Number(s.viewCount) || 0, Number(x.viewCount) || 0),
      lastViewedAt: iso(s.lastViewedAt) ?? iso(x.lastViewedAt),
    });
  });
  return leads;
}

// One Firestore read per document, so cache for 60s to keep reads (and load time) low.
export const getLeads = unstable_cache(loadLeads, ["website-leads"], { revalidate: 60 });

export function computeStats(leads: Lead[]) {
  const now = Date.now();
  const viewedLeads = leads.filter((l) => l.viewed);
  const since = (l: Lead, ms: number) => !!l.lastViewedAt && now - Date.parse(l.lastViewedAt) < ms;

  const group = (key: (l: Lead) => string): Group[] => {
    const m = new Map<string, Group>();
    for (const l of leads) {
      const k = key(l);
      const g = m.get(k) ?? { key: k, total: 0, viewed: 0, views: 0, rate: 0 };
      g.total++;
      g.viewed += l.viewed ? 1 : 0;
      g.views += l.viewCount;
      m.set(k, g);
    }
    return Array.from(m.values())
      .map((g) => ({ ...g, rate: pct(g.viewed, g.total) }))
      .sort((a, b) => b.rate - a.rate || b.total - a.total);
  };

  // Hour of each owner's latest view, in US Eastern (your leads are US businesses)
  const hours = Array<number>(24).fill(0);
  const fmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/New_York" });
  for (const l of viewedLeads) if (l.lastViewedAt) hours[Number(fmt.format(new Date(l.lastViewedAt))) % 24]++;

  const totalViews = leads.reduce((n, l) => n + l.viewCount, 0);
  return {
    total: leads.length,
    viewed: viewedLeads.length,
    notViewed: leads.length - viewedLeads.length,
    viewRate: pct(viewedLeads.length, leads.length),
    totalViews,
    avgViews: viewedLeads.length ? Math.round((totalViews / viewedLeads.length) * 10) / 10 : 0,
    hot: leads.filter((l) => l.viewCount >= 2).length,
    last24h: leads.filter((l) => since(l, 864e5)).length,
    last7d: leads.filter((l) => since(l, 6048e5)).length,
    byCategory: group((l) => l.category),
    byTemplate: group((l) => l.template),
    byProvider: group((l) => l.provider),
    hours,
  };
}

export type Stats = ReturnType<typeof computeStats>;

/** Plain-language takeaways for the cold email campaign. Groups need 3+ sites to count. */
export function buildInsights(s: Stats): string[] {
  const out: string[] = [];
  out.push(`${s.viewRate}% of your ${s.total} sites have been opened by the owner (${s.viewed} viewed, ${s.notViewed} not yet).`);
  if (s.hot) out.push(`${s.hot} leads opened their site 2+ times. They are your warmest: reply to or call these first.`);
  if (s.last24h || s.last7d) out.push(`${s.last24h} sites were viewed in the last 24 hours and ${s.last7d} in the last 7 days.`);

  const best = (g: Group[]) => g.find((x) => x.total >= 3);
  const cat = best(s.byCategory.filter((g) => g.key !== "Unknown"));
  if (cat) out.push(`Best category: ${cat.key} (${cat.rate}% viewed across ${cat.total} sites). Prioritise more leads like these.`);
  const tpl = best(s.byTemplate);
  if (tpl && s.byTemplate.length > 1) out.push(`Best template: ${tpl.key} (${tpl.rate}% viewed).`);

  const prov = s.byProvider.filter((g) => g.total >= 3);
  if (prov.length > 1) {
    const lo = prov[prov.length - 1];
    out.push(`Email provider "${prov[0].key}" has the highest view rate (${prov[0].rate}%) vs "${lo.key}" (${lo.rate}%).`);
  }

  if (s.viewed >= 5) {
    const h = s.hours.indexOf(Math.max(...s.hours));
    out.push(`Most owners open their site around ${h}:00 US Eastern. Schedule sends shortly before that.`);
  }
  if (s.notViewed) out.push(`${s.notViewed} sites were never opened. Test a new subject line or a shorter follow-up on them.`);
  return out;
}

/* ------------------------------------------------------------------ */
/* Single lookup used by /api/is-viewed                                */
/* ------------------------------------------------------------------ */

export async function findViewState(slug: string, email: string) {
  const col = collection(db, "websites");
  const found = new Map<string, Raw>();

  const byId = async (id: string) => {
    if (!id || id.includes("/")) return;
    const s = await getDoc(doc(db, "websites", id));
    if (s.exists()) found.set(s.id, s.data());
  };
  const byField = async (field: string, value: string) => {
    const s = await getDocs(query(col, where(field, "==", value), limit(5)));
    s.forEach((d) => found.set(d.id, d.data()));
  };

  await Promise.all([
    ...(slug ? [byId(slug), byField("slug", slug), byField("websiteSlug", slug)] : []),
    ...(email ? [byId(email), byField("ownerEmail", email), byField("FinalEmail", email), byField("Email", email)] : []),
  ]);

  // Lead docs hold the views on the site doc they point to
  for (const d of Array.from(found.values())) {
    if (typeof d.websiteSlug === "string" && !found.has(d.websiteSlug)) await byId(d.websiteSlug);
  }

  const all = Array.from(found.values());
  const last = all.map((d) => iso(d.lastViewedAt)).filter((v): v is string => !!v).sort().pop() ?? null;
  return {
    found: all.length > 0,
    viewed: all.some(isViewedDoc),
    viewCount: Math.max(0, ...all.map((d) => Number(d.viewCount) || 0)),
    lastViewedAt: last,
  };
}