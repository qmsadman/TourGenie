import { useEffect, useState } from "react";
import { Loader2, CheckCircle2, XCircle, MinusCircle, AlertTriangle, Database, Mail, Server, FileCheck2, ExternalLink, RefreshCw } from "lucide-react";
import { adminApi } from "../../lib/api";
import { ErrorBanner } from "../../components/admin/ListShell";
import Button from "../../components/ui/Button";

// System health.
//
// Every integration in this app is optional: with no keys at all the database
// answers everything and the traveller-facing UI says the data is seeded. The
// price of that is that failure is invisible — a dead flight API, an
// unconfigured mailbox and a perfect deployment look identical from outside.
// This is the screen where they stop looking identical.

export default function Health() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checkingLinks, setCheckingLinks] = useState(false);

  function loadHealth() {
    setLoading(true);
    adminApi
      .health()
      .then(setHealth)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(loadHealth, []);

  async function recheckVisaLinks() {
    setCheckingLinks(true);
    setError("");
    try {
      await adminApi.visaGuides.checkLinks();
      loadHealth();
    } catch (err) {
      setError(err.message);
      setCheckingLinks(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-ink-500 text-sm py-12 justify-center">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking…
      </div>
    );
  }

  const db = health?.database || {};
  const missing = db.missing_reference_data || [];

  return (
    <div className="space-y-8">
      <ErrorBanner message={error} onDismiss={() => setError("")} />

      <section className="card p-6">
        <h3 className="font-display text-xl text-ink-900 mb-1 flex items-center gap-2">
          <Database className="w-4 h-4 text-teal" /> Database
        </h3>
        <p className="text-sm text-ink-600 mb-5">
          {db.name || "—"} on {db.host || "—"} · {db.state}
        </p>

        {missing.length > 0 ? (
          <div className="flex items-start gap-2 bg-sunset/10 border border-sunset/30 rounded-lg px-4 py-3 mb-5">
            <AlertTriangle className="w-4 h-4 text-sunset-dark mt-0.5 shrink-0" />
            <div className="text-sm text-sunset-dark">
              <p className="font-semibold mb-1">
                {missing.length} reference collection{missing.length === 1 ? " is" : "s are"} empty
              </p>
              <ul className="text-xs space-y-0.5">
                {missing.map((row) => (
                  <li key={row.collection}>
                    <span className="font-mono">{row.collection}</span> — {row.feature} answers nothing
                  </li>
                ))}
              </ul>
              <p className="text-xs mt-2">Run <span className="font-mono">npm run seed</span> to rebuild them.</p>
            </div>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-teal-dark mb-5">
            <CheckCircle2 className="w-4 h-4" /> Every reference collection the app reads from has data.
          </p>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5 max-h-72 overflow-y-auto pr-2">
          {(db.collections || []).map((collection) => (
            <div key={collection.name} className="flex items-baseline justify-between gap-2 text-sm border-b border-sand/60 py-1">
              <span className="font-mono text-xs text-ink-600 truncate">{collection.name}</span>
              <span className={`font-mono text-xs tabular-nums ${collection.count ? "text-ink-900/70" : "text-sunset-dark"}`}>
                {collection.count.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
        <p className="text-xs text-ink-500 mt-4 tabular-nums">
          {(db.total_documents || 0).toLocaleString()} documents across {(db.collections || []).length} collections
        </p>
      </section>

      <section className="card p-6">
        <h3 className="font-display text-xl text-ink-900 mb-1">External providers</h3>
        <p className="text-sm text-ink-600 mb-5">
          All optional. Without a key the database answers instead, and the traveller-facing screens label the
          result as seeded — which is why a failing provider is otherwise silent.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-500 border-b border-sand">
                <th className="pb-3 font-medium">Provider</th>
                <th className="pb-3 font-medium">Used for</th>
                <th className="pb-3 font-medium">Key</th>
                <th className="pb-3 font-medium">Last call</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {(health?.providers || []).map((provider) => (
                <tr key={provider.key}>
                  <td className="py-3 font-medium text-ink-900">{provider.label}</td>
                  <td className="py-3 text-ink-600 text-xs">{provider.purpose}</td>
                  <td className="py-3">
                    {provider.configured ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-dark">
                        <CheckCircle2 className="w-3.5 h-3.5" /> set
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink-500">
                        <MinusCircle className="w-3.5 h-3.5" /> not set
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-xs">
                    <LastCall call={provider.last_call} configured={provider.configured} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink-500 mt-4">
          "Not called yet" is counted from this server process starting, not from the last deploy.
        </p>
      </section>

      <section className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-xl text-ink-900 flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-teal" /> Official visa links
            </h3>
            <p className="text-sm text-ink-600 mt-0.5">
              Published government portals are checked weekly. Any link that fails to load or is older than 90 days since verification is flagged here.
            </p>
          </div>
          <Button variant="secondary" size="sm" icon={RefreshCw} loading={checkingLinks} onClick={recheckVisaLinks}>
            Check links now
          </Button>
        </div>

        {(health?.visa_links?.broken_count > 0 || health?.visa_links?.stale_verification_count > 0) && (
          <div className="flex items-start gap-2 bg-sunset/10 border border-sunset/30 rounded-lg px-4 py-3 mb-4 text-sm text-sunset-dark">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              {health.visa_links.broken_count > 0 && (
                <p className="font-semibold">
                  {health.visa_links.broken_count} published official visa link{health.visa_links.broken_count === 1 ? " is" : "s are"} failing reachability checks.
                </p>
              )}
              {health.visa_links.stale_verification_count > 0 && (
                <p>
                  {health.visa_links.stale_verification_count} visa entr{health.visa_links.stale_verification_count === 1 ? "y needs" : "ies need"} re-verification (&gt;90 days old).
                </p>
              )}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-500 border-b border-sand">
                <th className="pb-3 font-medium">Corridor</th>
                <th className="pb-3 font-medium">Official URL</th>
                <th className="pb-3 font-medium">Last check</th>
                <th className="pb-3 font-medium">Verified</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {(health?.visa_links?.entries || []).map((entry) => (
                <tr key={entry.id}>
                  <td className="py-3 font-medium text-ink-900">
                    {entry.nationality_name} → {entry.destination_country_name}
                  </td>
                  <td className="py-3 text-xs">
                    {entry.official_url ? (
                      <a
                        href={entry.official_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-teal-dark hover:underline"
                      >
                        {entry.official_url}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-3 text-xs">
                    {!entry.link_check?.last_checked_at ? (
                      <span className="text-ink-500">not checked yet</span>
                    ) : entry.link_check.ok ? (
                      <span className="inline-flex items-center gap-1 text-teal-dark">
                        <CheckCircle2 className="w-3.5 h-3.5" /> HTTP {entry.link_check.status_code || 200} ·{" "}
                        {new Date(entry.link_check.last_checked_at).toLocaleDateString()}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-sunset-dark font-medium">
                        <XCircle className="w-3.5 h-3.5" /> {entry.link_check.error || "Failed"} ·{" "}
                        {new Date(entry.link_check.last_checked_at).toLocaleDateString()}
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-xs">
                    {entry.last_verified_at ? new Date(entry.last_verified_at).toLocaleDateString() : "Never"}
                    {entry.needs_recheck && (
                      <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full bg-gold/20 text-ink-900 text-3xs font-semibold">
                        Needs re-checking
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {(health?.visa_links?.entries || []).length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-xs text-ink-500">
                    No published visa entries yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-6">
        <section className="card p-6">
          <h3 className="font-display text-xl text-ink-900 mb-4 flex items-center gap-2">
            <Mail className="w-4 h-4 text-teal" /> Outgoing email
          </h3>
          <dl className="space-y-2.5 text-sm">
            <Row label="Mode" value={health?.mail?.mode} warn={!health?.mail?.configured} />
            <Row label="Host" value={health?.mail?.host} />
            <Row label="From" value={health?.mail?.from || "—"} />
          </dl>
          {!health?.mail?.configured && (
            <p className="text-xs text-ink-600 mt-4">
              Password reset codes are written to the server log instead of being sent
              {health?.mail?.production ? " — which in production means nobody receives them." : "."}
            </p>
          )}
        </section>

        <section className="card p-6">
          <h3 className="font-display text-xl text-ink-900 mb-4 flex items-center gap-2">
            <Server className="w-4 h-4 text-teal" /> Server and seed
          </h3>
          <dl className="space-y-2.5 text-sm">
            <Row label="Environment" value={health?.server?.env} />
            <Row label="Node" value={health?.server?.node} />
            <Row
              label="Up since"
              value={health?.server?.started_at ? new Date(health.server.started_at).toLocaleString() : "—"}
            />
            <Row label="Seed version" value={health?.seed?.version} />
            <Row
              label="Last seeded"
              value={health?.seed?.last_run ? new Date(health.seed.last_run).toLocaleString() : "unknown"}
            />
            <Row
              label="Latest snapshot"
              value={
                health?.seed?.latest_snapshot
                  ? `${health.seed.latest_snapshot.period_key} · computed ${new Date(
                      health.seed.latest_snapshot.computed_at
                    ).toLocaleString()}`
                  : "none"
              }
            />
          </dl>
        </section>
      </div>

      {health?.generated_at && (
        <p className="text-xs text-ink-500">Checked {new Date(health.generated_at).toLocaleString()}</p>
      )}
    </div>
  );
}

function LastCall({ call, configured }) {
  if (!configured) return <span className="text-ink-500">—</span>;
  if (!call) return <span className="text-ink-500">not called yet</span>;
  return (
    <span className={`inline-flex items-start gap-1.5 ${call.ok ? "text-teal-dark" : "text-sunset-dark"}`}>
      {call.ok ? <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
      <span>
        {call.ok ? "worked" : "failed"} · {new Date(call.at).toLocaleTimeString()}
        {call.detail && <span className="block text-ink-500 max-w-xs">{call.detail}</span>}
      </span>
    </span>
  );
}

function Row({ label, value, warn }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-600 text-xs">{label}</dt>
      <dd className={`text-right ${warn ? "text-sunset-dark font-medium" : "text-ink-900/80"}`}>{value || "—"}</dd>
    </div>
  );
}
