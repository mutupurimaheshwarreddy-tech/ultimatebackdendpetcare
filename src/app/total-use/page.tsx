import { buildInsights, computeStats, getLeads, type Group } from "@/lib/websites";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campaign dashboard", robots: { index: false, follow: false } };

type SP = { key?: string; q?: string; filter?: string; limit?: string };

const SITE = process.env.NEXT_PUBLIC_SITE_BASE || "https://nexpetcare.com";

const when = (v: string | null) =>
  v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "-";

const CSS = `
.tu{--bg:#f5f6f8;--sf:#fff;--ink:#14181f;--mut:#626b79;--line:#dfe3ea;--acc:#0f766e;--ybg:#d9f3ee;--nbg:#fdecd3;--ntx:#9a4a07;background:var(--bg);color:var(--ink);min-height:100vh;padding:28px clamp(16px,4vw,48px);font:14px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
@media (prefers-color-scheme:dark){.tu{--bg:#0f1318;--sf:#171c23;--ink:#e8ebf0;--mut:#98a2b3;--line:#2a313c;--acc:#2dd4bf;--ybg:#0f3a35;--nbg:#3b2a10;--ntx:#fbbf6a}}
.tu h1{font-size:24px;margin:0}
.tu h2{font-size:15px;margin:0 0 10px}
.tu .sub,.tu .mut{color:var(--mut)}
.tu .sub{margin:4px 0 20px}
.tu .band{display:flex;flex-wrap:wrap;background:var(--sf);border:1px solid var(--line);border-radius:8px}
.tu .band div{flex:1 1 130px;padding:14px 16px;border-right:1px solid var(--line)}
.tu .band div:last-child{border-right:0}
.tu .band b{display:block;font-size:26px;line-height:1.2}
.tu .band span{color:var(--mut)}
.tu .sec{margin-top:28px}
.tu .two{display:grid;gap:32px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}
.tu ul{margin:0;padding-left:18px;max-width:70ch}
.tu li{margin:6px 0}
.tu table{width:100%;border-collapse:collapse}
.tu th,.tu td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
.tu th{color:var(--mut);font-weight:500;font-size:12px}
.tu .wrap{overflow-x:auto;background:var(--sf);border:1px solid var(--line);border-radius:8px}
.tu .bar{height:5px;margin-top:4px;border-radius:3px;background:var(--line)}
.tu .bar i{display:block;height:100%;border-radius:3px;background:var(--acc)}
.tu .badge{padding:2px 9px;border-radius:99px;font-size:12px;background:var(--nbg);color:var(--ntx)}
.tu .badge.y{background:var(--ybg);color:var(--acc)}
.tu .tabs{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}
.tu .tabs a{padding:5px 12px;border:1px solid var(--line);border-radius:99px;color:var(--ink);text-decoration:none}
.tu .tabs a.on{background:var(--acc);border-color:var(--acc);color:var(--bg)}
.tu input[type=text]{padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--sf);color:var(--ink);min-width:220px}
.tu .hrs{display:flex;align-items:flex-end;gap:2px;height:90px}
.tu .hrs i{flex:1;background:var(--acc);border-radius:2px 2px 0 0;min-height:2px}
.tu a{color:var(--acc)}
.tu a:focus-visible,.tu input:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
`;

function Breakdown({ title, rows }: { title: string; rows: Group[] }) {
  return (
    <div>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr><th>Group</th><th>Sites</th><th>Viewed</th><th>View rate</th></tr>
        </thead>
        <tbody>
          {rows.slice(0, 8).map((r) => (
            <tr key={r.key}>
              <td>{r.key}</td>
              <td>{r.total}</td>
              <td>{r.viewed}</td>
              <td style={{ minWidth: 110 }}>
                {r.rate}%
                <div className="bar"><i style={{ width: `${r.rate}%` }} /></div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function TotalUsePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;

  const secret = process.env.DASHBOARD_KEY;
  if (secret && sp.key !== secret) {
    return (
      <main style={{ padding: 32, fontFamily: "system-ui" }}>
        <h1>Access needed</h1>
        <p>Open this page with ?key=your-dashboard-key.</p>
      </main>
    );
  }

  const leads = await getLeads();
  const s = computeStats(leads);
  const insights = buildInsights(s);

  const filter = sp.filter ?? "all";
  const q = (sp.q ?? "").toLowerCase().trim();
  const max = Number(sp.limit) || 150;

  const rows = leads
    .filter((l) => (filter === "viewed" ? l.viewed : filter === "unviewed" ? !l.viewed : filter === "hot" ? l.viewCount >= 2 : true))
    .filter((l) => !q || `${l.name} ${l.email} ${l.slug}`.toLowerCase().includes(q))
    .sort(
      (a, b) =>
        Number(b.viewed) - Number(a.viewed) ||
        (b.lastViewedAt ?? "").localeCompare(a.lastViewedAt ?? "") ||
        a.name.localeCompare(b.name)
    );
  const shown = rows.slice(0, max);

  const href = (o: Partial<SP>) => {
    const p = new URLSearchParams();
    Object.entries({ ...sp, ...o }).forEach(([k, v]) => {
      if (v) p.set(k, v);
    });
    return `?${p}`;
  };

  const tabs: [string, string, number][] = [
    ["all", "All", s.total],
    ["viewed", "Viewed", s.viewed],
    ["unviewed", "Not viewed", s.notViewed],
    ["hot", "2+ views", s.hot],
  ];
  const peak = Math.max(1, ...s.hours);

  return (
    <main className="tu">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <h1>Campaign dashboard</h1>
      <p className="sub">{s.total} websites tracked. Numbers refresh every minute.</p>

      <div className="band">
        <div><b>{s.total}</b><span>Websites</span></div>
        <div><b>{s.viewed}</b><span>Viewed</span></div>
        <div><b>{s.viewRate}%</b><span>View rate</span></div>
        <div><b>{s.totalViews}</b><span>Total views</span></div>
        <div><b>{s.avgViews}</b><span>Views per viewer</span></div>
        <div><b>{s.hot}</b><span>Viewed 2+ times</span></div>
        <div><b>{s.notViewed}</b><span>Not viewed</span></div>
      </div>

      <section className="sec two">
        <div>
          <h2>What the data says</h2>
          <ul>{insights.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div>
          <h2>When owners open their site (US Eastern)</h2>
          <div className="hrs">
            {s.hours.map((n, h) => (
              <i key={h} title={`${h}:00, ${n} sites`} style={{ height: `${(n / peak) * 100}%` }} />
            ))}
          </div>
          <div className="mut" style={{ display: "flex", justifyContent: "space-between" }}>
            <span>0:00</span><span>12:00</span><span>23:00</span>
          </div>
          <p className="mut">Based on each owner&rsquo;s most recent view.</p>
        </div>
      </section>

      <section className="sec two">
        <Breakdown title="By category" rows={s.byCategory} />
        <Breakdown title="By template" rows={s.byTemplate} />
        <Breakdown title="By email provider" rows={s.byProvider} />
      </section>

      <section className="sec">
        <h2>All leads</h2>
        <form className="tabs">
          {sp.key && <input type="hidden" name="key" value={sp.key} />}
          <input type="hidden" name="filter" value={filter} />
          {tabs.map(([f, label, n]) => (
            <a key={f} className={filter === f ? "on" : ""} href={href({ filter: f, limit: undefined })}>
              {label} ({n})
            </a>
          ))}
          <input type="text" name="q" defaultValue={sp.q} placeholder="Search name, email or slug" aria-label="Search leads" />
        </form>

        <div className="wrap">
          <table>
            <thead>
              <tr>
                <th>Lead</th><th>Email</th><th>Category</th><th>Template</th><th>Status</th><th>Views</th><th>Last viewed (IST)</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.slug.includes("@") ? l.name : <a href={`${SITE}/${l.slug}`} target="_blank" rel="noreferrer">{l.name}</a>}
                  </td>
                  <td>{l.email || "-"}</td>
                  <td>{l.category}</td>
                  <td>{l.template}</td>
                  <td><span className={`badge${l.viewed ? " y" : ""}`}>{l.viewed ? "Viewed" : "Not viewed"}</span></td>
                  <td>{l.viewCount}</td>
                  <td>{when(l.lastViewedAt)}</td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={7}>No leads match. Clear the search or pick another filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length > shown.length && (
          <p><a href={href({ limit: String(max + 200) })}>Show 200 more ({rows.length - shown.length} left)</a></p>
        )}
      </section>
    </main>
  );
}