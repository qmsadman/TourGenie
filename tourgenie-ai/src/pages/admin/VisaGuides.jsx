import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Eye,
  EyeOff,
  Loader2,
  X,
} from "lucide-react";
import { adminApi } from "../../lib/api";
import useAdminList from "../../hooks/useAdminList";
import Overlay from "../../components/ui/Overlay";
import Button from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";
import {
  AdminToolbar,
  AdminSelect,
  Pager,
  ListState,
  ErrorBanner,
} from "../../components/admin/ListShell";

const EMPTY_FORM = {
  destination_country_code: "TH",
  destination_country_name: "Thailand",
  nationality_code: "BD",
  nationality_name: "Bangladesh",
  visa_required: "e_visa",
  visa_types_text: "",
  steps_json: JSON.stringify(
    [{ step_number: 1, title: "Apply online", description: "Complete the application on the official portal." }],
    null,
    2
  ),
  documents_text: "",
  indicative_fee: 0,
  fee_currency: "BDT",
  fee_note: "",
  processing_time: "",
  validity: "",
  payment_method: "",
  official_url: "",
  authorized_agency: false,
  authorized_agency_name: "",
  source_url: "",
  summary: "",
  notes: "",
  is_published: false,
  is_active: true,
};

function toForm(row) {
  if (!row) return { ...EMPTY_FORM };
  return {
    destination_country_code: row.destination_country_code || "",
    destination_country_name: row.destination_country_name || "",
    nationality_code: row.nationality_code || "",
    nationality_name: row.nationality_name || "",
    visa_required: row.visa_required || "yes",
    visa_types_text: (row.visa_types || []).join("\n"),
    steps_json: JSON.stringify(row.steps || [], null, 2),
    documents_text: (row.documents_required || []).join("\n"),
    indicative_fee: row.indicative_fee ?? 0,
    fee_currency: row.fee_currency || "BDT",
    fee_note: row.fee_note || "",
    processing_time: row.processing_time || "",
    validity: row.validity || "",
    payment_method: row.payment_method || "",
    official_url: row.official_url || "",
    authorized_agency: Boolean(row.authorized_agency),
    authorized_agency_name: row.authorized_agency_name || "",
    source_url: row.source_url || "",
    summary: row.summary || "",
    notes: row.notes || "",
    is_published: Boolean(row.is_published),
    is_active: row.is_active !== false,
  };
}

export default function VisaGuides() {
  const [filterMode, setFilterMode] = useState("all");
  const [editing, setEditing] = useState(null); // null | "new" | row
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [actionError, setActionError] = useState("");
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkBanner, setCheckBanner] = useState("");
  const [busyId, setBusyId] = useState(null);

  const list = useAdminList(
    useCallback((params) => adminApi.visaGuides.list(params), []),
    {
      defaultSort: "destination_country_name",
      extra:
        filterMode === "published"
          ? { published: "true" }
          : filterMode === "draft"
            ? { published: "false" }
            : filterMode === "recheck"
              ? { needs_recheck: "true" }
              : filterMode === "broken"
                ? { broken_link: "true" }
                : filterMode === "deleted"
                  ? { deleted: "true" }
                  : {},
    }
  );

  useEffect(() => {
    list.setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterMode]);

  function openNew() {
    setForm({ ...EMPTY_FORM });
    setFormError("");
    setEditing("new");
  }

  function openEdit(row) {
    setForm(toForm(row));
    setFormError("");
    setEditing(row);
  }

  async function handleSave(e) {
    e.preventDefault();
    setFormError("");
    let parsedSteps = [];
    try {
      parsedSteps = JSON.parse(form.steps_json || "[]");
      if (!Array.isArray(parsedSteps)) throw new Error("Steps JSON must be an array");
    } catch (err) {
      setFormError(`Invalid steps JSON: ${err.message}`);
      return;
    }

    const payload = {
      destination_country_code: form.destination_country_code,
      destination_country_name: form.destination_country_name,
      nationality_code: form.nationality_code,
      nationality_name: form.nationality_name,
      visa_required: form.visa_required,
      visa_types: form.visa_types_text,
      steps: parsedSteps,
      documents_required: form.documents_text,
      indicative_fee: Number(form.indicative_fee) || 0,
      fee_currency: form.fee_currency,
      fee_note: form.fee_note,
      processing_time: form.processing_time,
      validity: form.validity,
      payment_method: form.payment_method,
      official_url: form.official_url,
      authorized_agency: form.authorized_agency,
      authorized_agency_name: form.authorized_agency_name,
      source_url: form.source_url,
      summary: form.summary,
      notes: form.notes,
      is_published: form.is_published,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editing === "new") {
        await adminApi.visaGuides.create(payload);
      } else {
        await adminApi.visaGuides.update(editing._id, payload);
      }
      setEditing(null);
      list.reload();
    } catch (err) {
      setFormError(err.message || "Could not save visa guide");
    } finally {
      setSaving(false);
    }
  }

  async function runAction(id, fn) {
    setBusyId(id);
    setActionError("");
    try {
      await fn();
      list.reload();
    } catch (err) {
      setActionError(err.message || "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCheckAllLinks() {
    setCheckingAll(true);
    setActionError("");
    setCheckBanner("");
    try {
      const res = await adminApi.visaGuides.checkLinks();
      const failed = (res.results || []).filter((r) => !r.ok).length;
      setCheckBanner(
        `Checked ${res.checked} published official link${res.checked === 1 ? "" : "s"} — ${
          failed === 0 ? "all responded cleanly." : `${failed} failed to respond.`
        }`
      );
      list.reload();
    } catch (err) {
      setActionError(err.message || "Link check failed");
    } finally {
      setCheckingAll(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-ink-900">Visa guidance catalogue</h3>
          <p className="text-sm text-ink-600">
            Government portal links require admin review before publishing. Entries older than 90 days are flagged for re-checking.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            loading={checkingAll}
            onClick={handleCheckAllLinks}
          >
            Check all links
          </Button>
          <Button size="sm" icon={Plus} onClick={openNew}>
            Add visa guide
          </Button>
        </div>
      </div>

      <ErrorBanner message={actionError || list.error} onDismiss={() => setActionError("")} />

      {checkBanner && (
        <div className="flex items-center justify-between gap-2 bg-teal/10 border border-teal/30 text-teal-dark text-sm rounded-xl px-4 py-2.5">
          <span>{checkBanner}</span>
          <button onClick={() => setCheckBanner("")} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <AdminToolbar
        search={list.search}
        onSearch={list.setSearch}
        searchPlaceholder="Search country, code or official URL…"
      >
        <AdminSelect
          value={filterMode}
          onChange={setFilterMode}
          options={[
            { value: "all", label: "All active" },
            { value: "published", label: "Published" },
            { value: "draft", label: "Unpublished" },
            { value: "recheck", label: "Needs re-checking (>90d)" },
            { value: "broken", label: "Failing links" },
            { value: "deleted", label: "Deleted" },
          ]}
        />
      </AdminToolbar>

      <ListState
        loading={list.loading}
        empty={!list.loading && list.rows.length === 0}
        emptyText="No visa guides match this filter."
      >
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-500 border-b border-sand">
                <th className="py-3 px-4 font-medium">Corridor</th>
                <th className="py-3 px-4 font-medium">Requirement</th>
                <th className="py-3 px-4 font-medium">Official URL</th>
                <th className="py-3 px-4 font-medium">Link health</th>
                <th className="py-3 px-4 font-medium">Verified</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {list.rows.map((row) => {
                const busy = busyId === row._id;
                const linkOk = row.link_check?.ok;
                return (
                  <tr key={row._id} className="hover:bg-paper/60">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-ink-900">
                        {row.nationality_name} ({row.nationality_code}) → {row.destination_country_name} ({row.destination_country_code})
                      </p>
                      <p className="text-xs text-ink-500">{row.processing_time || "—"}</p>
                    </td>
                    <td className="py-3 px-4">
                      <Badge tone={row.visa_required === "no" ? "teal" : row.visa_required === "on_arrival" ? "gold" : "sunset"}>
                        {row.visa_required}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      {row.official_url ? (
                        <a
                          href={row.official_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-mono text-teal-dark hover:underline truncate max-w-[220px]"
                        >
                          {row.official_url}
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-xs text-ink-500">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {!row.link_check?.last_checked_at ? (
                        <span className="text-ink-500">Unchecked</span>
                      ) : linkOk ? (
                        <span className="inline-flex items-center gap-1 text-teal-dark font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> HTTP {row.link_check.status_code || 200}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-sunset-dark font-medium">
                          <XCircle className="w-3.5 h-3.5" /> {row.link_check.error || "Failed"}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="space-y-1">
                        <span className="block text-ink-700">
                          {row.last_verified_at ? new Date(row.last_verified_at).toLocaleDateString() : "Never"}
                        </span>
                        {/* FR-25.13 — Needs re-checking badge when >90 days old */}
                        {row.needs_recheck && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gold/20 text-ink-900 text-3xs font-semibold">
                            <AlertTriangle className="w-3 h-3 text-sunset-dark" /> Needs re-checking
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {row.deleted_at ? (
                        <Badge tone="neutral">Deleted</Badge>
                      ) : row.is_published ? (
                        <Badge tone="teal">Published</Badge>
                      ) : (
                        <Badge tone="gold">Unpublished</Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {row.deleted_at ? (
                          <button
                            disabled={busy}
                            onClick={() => runAction(row._id, () => adminApi.visaGuides.restore(row._id))}
                            title="Restore"
                            className="p-1.5 rounded-lg text-teal-dark hover:bg-teal/10"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        ) : (
                          <>
                            <button
                              disabled={busy}
                              onClick={() => runAction(row._id, () => adminApi.visaGuides.verify(row._id))}
                              title="Verify now & probe link"
                              className="p-1.5 rounded-lg text-teal-dark hover:bg-teal/10"
                            >
                              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                            </button>
                            <button
                              disabled={busy}
                              onClick={() =>
                                runAction(row._id, () =>
                                  row.is_published
                                    ? adminApi.visaGuides.unpublish(row._id)
                                    : adminApi.visaGuides.publish(row._id)
                                )
                              }
                              title={row.is_published ? "Unpublish" : "Publish"}
                              className="p-1.5 rounded-lg text-ink-600 hover:bg-sand/40"
                            >
                              {row.is_published ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => openEdit(row)}
                              title="Edit"
                              className="p-1.5 rounded-lg text-ink-600 hover:bg-sand/40"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => runAction(row._id, () => adminApi.visaGuides.remove(row._id))}
                              title="Delete"
                              className="p-1.5 rounded-lg text-sunset-dark hover:bg-sunset/10"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ListState>

      <Pager page={list.page} pages={list.pages} total={list.total} onPage={list.setPage} />

      <Overlay open={Boolean(editing)} onClose={() => setEditing(null)} maxWidth="max-w-2xl">
        <div className="p-6 max-h-[85vh] overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-xl text-ink-900">
              {editing === "new" ? "New visa guide" : "Edit visa guide"}
            </h3>
            <button onClick={() => setEditing(null)} className="text-ink-500 hover:text-ink-900">
              <X className="w-5 h-5" />
            </button>
          </div>

          {formError && (
            <div className="bg-sunset/10 border border-sunset/30 text-sunset-dark text-sm rounded-lg px-3 py-2 mb-4">
              {formError}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4 text-sm">
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Destination country code *</span>
                <input
                  required
                  maxLength={2}
                  value={form.destination_country_code}
                  onChange={(e) => setForm({ ...form, destination_country_code: e.target.value.toUpperCase() })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Destination country name *</span>
                <input
                  required
                  value={form.destination_country_name}
                  onChange={(e) => setForm({ ...form, destination_country_name: e.target.value })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Nationality code (* for all foreign) *</span>
                <input
                  required
                  maxLength={2}
                  value={form.nationality_code}
                  onChange={(e) => setForm({ ...form, nationality_code: e.target.value.toUpperCase() })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Nationality name *</span>
                <input
                  required
                  value={form.nationality_name}
                  onChange={(e) => setForm({ ...form, nationality_name: e.target.value })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Requirement *</span>
                <select
                  value={form.visa_required}
                  onChange={(e) => setForm({ ...form, visa_required: e.target.value })}
                  className="input"
                >
                  <option value="e_visa">e-Visa</option>
                  <option value="on_arrival">Visa on arrival</option>
                  <option value="yes">Visa required</option>
                  <option value="no">No visa needed</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Processing time</span>
                <input
                  value={form.processing_time}
                  onChange={(e) => setForm({ ...form, processing_time: e.target.value })}
                  placeholder="About 10 working days"
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Indicative fee</span>
                <input
                  type="number"
                  min={0}
                  value={form.indicative_fee}
                  onChange={(e) => setForm({ ...form, indicative_fee: e.target.value })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Fee currency</span>
                <input
                  maxLength={6}
                  value={form.fee_currency}
                  onChange={(e) => setForm({ ...form, fee_currency: e.target.value.toUpperCase() })}
                  className="input"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs text-ink-600 block mb-1">Official application URL (HTTPS government domain)</span>
              <input
                type="url"
                value={form.official_url}
                onChange={(e) => setForm({ ...form, official_url: e.target.value })}
                placeholder="https://www.thaievisa.go.th"
                className="input"
              />
            </label>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-ink-700">
                <input
                  type="checkbox"
                  checked={form.authorized_agency}
                  onChange={(e) => setForm({ ...form, authorized_agency: e.target.checked })}
                />
                Government-authorized visa agency
              </label>
              {form.authorized_agency && (
                <input
                  value={form.authorized_agency_name}
                  onChange={(e) => setForm({ ...form, authorized_agency_name: e.target.value })}
                  placeholder="Authorized agency name"
                  className="input flex-1 min-w-[200px]"
                />
              )}
            </div>

            <label className="block">
              <span className="text-xs text-ink-600 block mb-1">Source URL (optional)</span>
              <input
                type="url"
                value={form.source_url}
                onChange={(e) => setForm({ ...form, source_url: e.target.value })}
                className="input"
              />
            </label>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Validity</span>
                <input
                  value={form.validity}
                  onChange={(e) => setForm({ ...form, validity: e.target.value })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Fee note</span>
                <input
                  value={form.fee_note}
                  onChange={(e) => setForm({ ...form, fee_note: e.target.value })}
                  className="input"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs text-ink-600 block mb-1">Where & how to pay</span>
              <input
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                className="input"
              />
            </label>

            <label className="block">
              <span className="text-xs text-ink-600 block mb-1">Summary</span>
              <textarea
                rows={2}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
                className="input"
              />
            </label>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Visa types (one per line)</span>
                <textarea
                  rows={3}
                  value={form.visa_types_text}
                  onChange={(e) => setForm({ ...form, visa_types_text: e.target.value })}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-600 block mb-1">Required documents (one per line)</span>
                <textarea
                  rows={3}
                  value={form.documents_text}
                  onChange={(e) => setForm({ ...form, documents_text: e.target.value })}
                  className="input"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs text-ink-600 block mb-1">Process steps (JSON array)</span>
              <textarea
                rows={5}
                value={form.steps_json}
                onChange={(e) => setForm({ ...form, steps_json: e.target.value })}
                className="input font-mono text-xs"
              />
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-800">
              <input
                type="checkbox"
                checked={form.is_published}
                onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
              />
              Published (approved for travellers & guests)
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" type="button" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                Save visa guide
              </Button>
            </div>
          </form>
        </div>
      </Overlay>
    </div>
  );
}
