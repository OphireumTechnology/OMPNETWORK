import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Archive,
  RotateCcw,
  Eye,
  EyeOff,
  Plus,
  Send,
  History,
  Globe,
  Mail,
  Calendar,
} from 'lucide-react';

export interface AdminFetchHelper {
  (path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: any }>;
}

const fmtMinor = (minor: number | null | undefined, currency = 'USD'): string => {
  if (minor === null || minor === undefined) return 'Custom / Hidden';
  const sym = currency === 'PHP' ? '₱' : '$';
  return `${sym}${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const CatalogPimModule: React.FC<{
  mode: 'products' | 'services';
  products: any[];
  priceHistory: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ mode, products, priceHistory, adminFetch, onRefresh, onNotify }) => {
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editPriceDollars, setEditPriceDollars] = useState('');
  const [editReason, setEditReason] = useState('');

  // Create form state
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('website-digital');
  const [itemType, setItemType] = useState(mode === 'services' ? 'service' : 'product');
  const [shortDescription, setShortDescription] = useState('');
  const [baseDollars, setBaseDollars] = useState('1500');
  const [publicPriceVisible, setPublicPriceVisible] = useState(true);
  const [isPublished, setIsPublished] = useState(true);

  const filtered = products.filter((p) => {
    if (!showArchived && p.archivedAt) return false;
    if (mode === 'services' && p.itemType !== 'service' && p.itemType !== 'subscription') return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        String(p.title).toLowerCase().includes(q) ||
        String(p.sku).toLowerCase().includes(q) ||
        String(p.categoryLabel || p.categoryId).toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const minor = baseDollars.trim() ? Math.round(Number(baseDollars) * 100) : null;
    const res = await adminFetch('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify({
        title,
        categoryId,
        itemType,
        shortDescription,
        basePriceMinor: Number.isFinite(minor as number) ? minor : null,
        publicPriceVisible,
        isPublished,
      }),
    });
    if (res.ok) {
      setTitle('');
      setShortDescription('');
      setShowCreate(false);
      onNotify(`Created catalog item "${res.data?.product?.title}"`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to create catalog item.');
    }
  };

  const handleToggle = async (product: any, patch: Record<string, unknown>, reason: string) => {
    const res = await adminFetch(`/api/admin/products/${encodeURIComponent(product.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...patch, changeReason: reason }),
    });
    if (res.ok) {
      onNotify(`Updated "${product.title}" — ${reason}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Update failed.');
    }
  };

  const handleSavePrice = async (product: any) => {
    const minor = Math.round(Number(editPriceDollars) * 100);
    if (!Number.isFinite(minor) || minor < 0) {
      onNotify('Enter a valid non-negative price.');
      return;
    }
    await handleToggle(
      product,
      product.pricingModel === 'monthly' ? { monthlyPriceMinor: minor } : { basePriceMinor: minor },
      editReason.trim() || 'Admin price update'
    );
    setEditingPriceId(null);
    setEditPriceDollars('');
    setEditReason('');
  };

  const handleDuplicate = async (id: string) => {
    const res = await adminFetch(`/api/admin/products/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
    if (res.ok) {
      onNotify(`Duplicated item as "${res.data?.product?.title}" (draft)`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to duplicate catalog item.');
    }
  };

  const handleArchive = async (product: any) => {
    const res = await adminFetch(`/api/admin/products/${encodeURIComponent(product.id)}/archive`, {
      method: 'POST',
      body: JSON.stringify({ archive: !product.archivedAt }),
    });
    if (res.ok) {
      onNotify(product.archivedAt ? `Restored "${product.title}"` : `Archived "${product.title}"`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to update catalog archive state.');
    }
  };

  const handleRollback = async (productId: string, version: number) => {
    const res = await adminFetch(`/api/admin/products/${encodeURIComponent(productId)}/rollback`, {
      method: 'POST',
      body: JSON.stringify({ targetVersion: version, reason: `Rolled back to v${version}` }),
    });
    if (res.ok) {
      onNotify(`Rolled back catalog item to version v${version}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Catalog version rollback failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-white">
            {mode === 'services' ? 'Services & Pricing Catalog' : 'Products, Packages & Digital Offerings (PIM)'}
          </h2>
          <p className="text-xs text-slate-400">
            Database-driven catalog synchronized with the public website and client portal. Hidden prices are strictly stripped at the API boundary.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU, title, division..."
            className="w-56 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00C2C7] focus:outline-none"
          />
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Archived
          </label>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-[#00d6db]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Offering
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 rounded border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-3">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Offering Title"
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            <option value="website-digital">01 · Website & Digital</option>
            <option value="ai-agents">02 · AI & AI Agents</option>
            <option value="blockchain-web3">03 · Blockchain & Web3</option>
            <option value="enterprise-mobile">04 · Enterprise & Mobile</option>
            <option value="automation-systems">05 · Automation & BI</option>
            <option value="cloud-cybersecurity">06 · Cloud & Security</option>
            <option value="modernization-care">07 · Modernization & Care</option>
            <option value="signature-packages">10 · Signature Suites</option>
          </select>
          <select
            value={itemType}
            onChange={(e) => setItemType(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            <option value="service">Service</option>
            <option value="product">Product</option>
            <option value="package">Package</option>
            <option value="subscription">Subscription</option>
            <option value="digital_asset">Digital Asset</option>
          </select>
          <input
            value={shortDescription}
            onChange={(e) => setShortDescription(e.target.value)}
            placeholder="Short commercial description"
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-2"
          />
          <input
            type="number"
            step="0.01"
            value={baseDollars}
            onChange={(e) => setBaseDollars(e.target.value)}
            placeholder="Base Price (USD)"
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white tabular-nums"
          />
          <div className="flex items-center gap-4 text-xs text-slate-300 md:col-span-2">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={publicPriceVisible} onChange={(e) => setPublicPriceVisible(e.target.checked)} />
              Show Public Price
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} />
              Publish Immediately
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300">
              Cancel
            </button>
            <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
              Save Offering
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-3 py-2.5">SKU / Offering</th>
              <th className="px-3 py-2.5">Division</th>
              <th className="px-3 py-2.5">Price (Minor-Unit Exact)</th>
              <th className="px-3 py-2.5">Visibility</th>
              <th className="px-3 py-2.5">Version</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.slice(0, 60).map((p) => {
              const activeMinor = p.pricingModel === 'monthly' ? p.monthlyPriceMinor : p.basePriceMinor;
              return (
                <tr key={p.id} className="hover:bg-slate-900/60">
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-100">{p.title}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {p.sku} · {p.itemType}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">{p.categoryLabel || p.categoryId}</td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-100">
                    {editingPriceId === p.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          value={editPriceDollars}
                          onChange={(e) => setEditPriceDollars(e.target.value)}
                          placeholder="USD"
                          className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                        />
                        <input
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="Reason"
                          className="w-32 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSavePrice(p)}
                          className="rounded bg-[#00C2C7] px-2 py-1 text-[11px] font-semibold text-slate-950"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPriceId(p.id);
                          setEditPriceDollars(activeMinor !== null && activeMinor !== undefined ? String(activeMinor / 100) : '');
                        }}
                        className="text-left hover:text-[#00C2C7]"
                        title="Click to edit price"
                      >
                        <div className="font-semibold">{fmtMinor(activeMinor, p.currency)}</div>
                        <div className="text-[11px] text-slate-500">{p.pricingLabel}</div>
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col gap-1 text-[11px]">
                      <span className={p.isPublished ? 'text-emerald-400' : 'text-amber-400'}>
                        {p.archivedAt ? 'ARCHIVED' : p.isPublished ? 'PUBLISHED' : 'DRAFT'}
                      </span>
                      <span className={p.publicPriceVisible ? 'text-slate-400' : 'text-cyan-400'}>
                        {p.publicPriceVisible ? 'Price Visible' : 'Price Hidden (Quote Mode)'}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-400">v{p.version}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggle(
                            p,
                            { publicPriceVisible: !p.publicPriceVisible },
                            p.publicPriceVisible ? 'Hide public price' : 'Show public price'
                          )
                        }
                        title={p.publicPriceVisible ? 'Hide Public Price' : 'Show Public Price'}
                        className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-[#00C2C7] hover:text-white"
                      >
                        {p.publicPriceVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggle(p, { isPublished: !p.isPublished }, p.isPublished ? 'Unpublish' : 'Publish')
                        }
                        className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-[#00C2C7]"
                      >
                        {p.isPublished ? 'Unpublish' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicate(p.id)}
                        title="Duplicate"
                        className="rounded border border-slate-700 p-1.5 text-slate-300 hover:text-white"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchive(p)}
                        title={p.archivedAt ? 'Restore' : 'Archive'}
                        className="rounded border border-slate-700 p-1.5 text-slate-300 hover:text-amber-300"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {priceHistory.length > 0 && (
        <div className="rounded border border-slate-800 bg-slate-900/50 p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <History className="h-4 w-4 text-[#00C2C7]" /> Immutable Price & Catalog Change History
          </div>
          <div className="space-y-2 text-xs">
            {priceHistory.slice(0, 10).map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 pb-2">
                <div>
                  <span className="font-mono text-cyan-400">{h.productId}</span> · v{h.version} ·{' '}
                  <span className="text-slate-200">{h.changeReason}</span>
                  <div className="text-[11px] text-slate-500">
                    {fmtMinor(h.previousBasePriceMinor, h.currency)} → {fmtMinor(h.newBasePriceMinor, h.currency)} · by {h.changedBy}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRollback(h.productId, h.version)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-[#00C2C7] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" /> Rollback v{h.version}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const WebsiteCmsModule: React.FC<{
  entries: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ entries, adminFetch, onRefresh, onNotify }) => {
  const [slug, setSlug] = useState('');
  const [sectionKey, setSectionKey] = useState('announcement');
  const [title, setTitle] = useState('');
  const [headline, setHeadline] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/website/content', {
      method: 'POST',
      body: JSON.stringify({
        slug,
        sectionKey,
        title,
        contentType: 'page_section',
        status: 'DRAFT',
        payload: { headline },
        seoTitle,
        seoDescription,
      }),
    });
    if (res.ok) {
      setSlug('');
      setTitle('');
      setHeadline('');
      onNotify(`Created CMS draft "${res.data?.entry?.slug}"`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'CMS create failed.');
    }
  };

  const handleTransition = async (entry: any, status: string) => {
    const res = await adminFetch(`/api/admin/website/content/${encodeURIComponent(entry.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        expectedVersion: entry.version,
        changeNote: `Workflow transition to ${status}`,
      }),
    });
    if (res.ok) {
      onNotify(`CMS entry "${entry.slug}" transitioned to ${status}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Transition failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Globe className="h-5 w-5 text-[#00C2C7]" /> Corporate Website Content Management System (CMS)
        </h2>
        <p className="text-xs text-slate-400">
          Manage published website blocks, SEO metadata, announcements, and legal notices with workflow approvals, optimistic concurrency control, and XSS sanitization.
        </p>
      </div>

      <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 rounded border border-slate-800 bg-slate-900/60 p-4 md:grid-cols-3">
        <input required value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug (e.g., q4-announcement)" className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Content Title" className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <input value={sectionKey} onChange={(e) => setSectionKey(e.target.value)} placeholder="Section Key" className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Headline / Body Copy (strictly sanitized)" className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-3" />
        <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} placeholder="SEO Meta Title" className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <input value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} placeholder="SEO Meta Description" className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
        <button type="submit" className="rounded bg-[#00C2C7] px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-[#00d6db]">
          Create CMS Draft
        </button>
      </form>

      <div className="space-y-3">
        {entries.map((e) => (
          <div key={e.id} className="rounded border border-slate-800 bg-slate-950 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">{e.title}</span>
                  <span className="font-mono text-[11px] text-slate-400">/{e.slug}</span>
                  <span className="font-mono text-[11px] text-cyan-400">v{e.version}</span>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  Status: <strong className="text-slate-200">{e.status}</strong> · Static SEO Status:{' '}
                  <span className="font-mono text-[11px] text-slate-300">{e.staticRebuildStatus}</span> · Updated by {e.updatedBy}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['IN_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED'] as const).map((nextStatus) => (
                  <button
                    key={nextStatus}
                    type="button"
                    disabled={e.status === nextStatus}
                    onClick={() => void handleTransition(e, nextStatus)}
                    className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#00C2C7] disabled:opacity-40"
                  >
                    {nextStatus}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const CommunicationsInboxModule: React.FC<{
  threads: any[];
  outboxOverview: { summary: any; records: any[] };
  adminFetch: AdminFetchHelper;
  onRetryOutbox?: (outboxId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ threads, outboxOverview, adminFetch, onRetryOutbox, onRefresh, onNotify }) => {
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadDetail, setThreadDetail] = useState<{ thread: any; messages: any[] } | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [internalNote, setInternalNote] = useState('');

  const openThread = async (threadId: string) => {
    setSelectedThreadId(threadId);
    const res = await adminFetch(`/api/admin/communications/inbox/${encodeURIComponent(threadId)}`);
    if (res.ok) setThreadDetail({ thread: res.data.thread, messages: res.data.messages || [] });
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThreadId || !replyBody.trim()) return;
    const res = await adminFetch(`/api/admin/communications/inbox/${encodeURIComponent(selectedThreadId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ bodyText: replyBody }),
    });
    if (res.ok) {
      setReplyBody('');
      onNotify(`Reply recorded with truthful delivery state: ${res.data?.deliveryStatus}`);
      await openThread(selectedThreadId);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to dispatch reply.');
    }
  };

  const handleAddNote = async () => {
    if (!selectedThreadId || !internalNote.trim()) return;
    const res = await adminFetch(`/api/admin/communications/inbox/${encodeURIComponent(selectedThreadId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ internalNote }),
    });
    if (res.ok) {
      setInternalNote('');
      onNotify('Internal staff note added.');
      await openThread(selectedThreadId);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Mail className="h-5 w-5 text-[#00C2C7]" /> Corporate Communications & Official Inbox
        </h2>
        <p className="text-xs text-slate-400">
          Inbound messages routed to contact@ophireummultimedia.com plus transactional email outbox telemetry with truthful provider delivery states.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded border border-slate-800 bg-slate-950 p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Corporate Inbox Threads ({threads.length})
          </div>
          {threads.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No inbound threads received yet. Configure Resend inbound webhook to /api/webhooks/resend/inbound.
            </p>
          ) : (
            <div className="space-y-2">
              {threads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void openThread(t.id)}
                  className={`w-full rounded border p-2.5 text-left text-xs ${
                    selectedThreadId === t.id
                      ? 'border-[#00C2C7] bg-slate-900'
                      : 'border-slate-800 bg-slate-950 hover:bg-slate-900/60'
                  }`}
                >
                  <div className="font-medium text-white">{t.subject}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {t.fromEmail} · {t.status} · {t.messageCount} msg(s)
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-slate-800 bg-slate-950 p-4 lg:col-span-2">
          {!threadDetail ? (
            <p className="py-12 text-center text-xs text-slate-500">Select an inbox thread to inspect messages and send branded replies.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="text-sm font-semibold text-white">{threadDetail.thread.subject}</div>
                  <div className="text-xs text-slate-400">
                    {threadDetail.thread.threadCode} · From: {threadDetail.thread.fromEmail}
                  </div>
                </div>
                <span className="font-mono text-xs text-cyan-400">{threadDetail.thread.status}</span>
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto">
                {threadDetail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded border p-3 text-xs ${
                      m.direction === 'outbound'
                        ? 'border-cyan-900/60 bg-slate-900/80'
                        : 'border-slate-800 bg-slate-950'
                    }`}
                  >
                    <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                      <span>
                        {m.direction.toUpperCase()} · {m.senderEmail} → {m.recipientEmail}
                      </span>
                      <span className="font-mono">{m.deliveryStatus}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-200">{m.textBody}</p>
                  </div>
                ))}
              </div>

              <form onSubmit={handleReply} className="space-y-2">
                <textarea
                  rows={3}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write branded reply from contact@ophireummultimedia.com..."
                  className="w-full rounded border border-slate-700 bg-slate-900 p-2.5 text-xs text-white"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      value={internalNote}
                      onChange={(e) => setInternalNote(e.target.value)}
                      placeholder="Add internal staff note..."
                      className="flex-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddNote()}
                      className="rounded border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:border-[#00C2C7]"
                    >
                      Save Note
                    </button>
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950"
                  >
                    <Send className="h-3.5 w-3.5" /> Send Reply
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      <div className="rounded border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Transactional Email Outbox Delivery Ledger
          </div>
          {outboxOverview.summary && (
            <div className="flex flex-wrap gap-3 font-mono text-[11px] text-slate-400 tabular-nums">
              <span>Total: {outboxOverview.summary.total}</span>
              <span>Queued: {outboxOverview.summary.queued}</span>
              <span>Accepted: {outboxOverview.summary.dispatched}</span>
              <span>Delivered: {outboxOverview.summary.delivered}</span>
              <span>Failed: {outboxOverview.summary.failed}</span>
              <span>Unconfigured: {outboxOverview.summary.unconfigured}</span>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Reference</th>
                <th className="py-2 pr-3">Recipient</th>
                <th className="py-2 pr-3">Subject</th>
                <th className="py-2 pr-3">Delivery State</th>
                <th className="py-2 pr-3">Attempts</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {outboxOverview.records.slice(0, 20).map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 font-mono text-cyan-400">{r.entityReference}</td>
                  <td className="py-2 pr-3 text-slate-300">{r.recipientEmail}</td>
                  <td className="py-2 pr-3 text-slate-200">{r.subject}</td>
                  <td className="py-2 pr-3 font-mono text-slate-300">{String(r.status).toUpperCase()}</td>
                  <td className="py-2 pr-3 tabular-nums text-slate-400">{r.deliveryAttempts}</td>
                  <td className="py-2 text-right">
                    {onRetryOutbox && (r.status === 'failed' || r.status === 'dead_letter' || r.status === 'bounced') ? (
                      <button
                        type="button"
                        onClick={() => void onRetryOutbox(r.id)}
                        className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-cyan-300 hover:border-[#00C2C7]"
                      >
                        Retry
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-600">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const AppointmentsAdminModule: React.FC<{
  appointments: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ appointments, adminFetch, onRefresh, onNotify }) => {
  const handleStatus = async (ref: string, status: string) => {
    const res = await adminFetch(`/api/admin/appointments/${encodeURIComponent(ref)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onNotify(`Appointment ${ref} updated to ${status}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to update appointment.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Calendar className="h-5 w-5 text-[#00C2C7]" /> Appointments & Consultation Scheduling
        </h2>
        <p className="text-xs text-slate-400">
          Operating timezone: Asia/Manila (UTC+08:00). Confirm, review, or cancel scheduled consultations.
        </p>
      </div>
      <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Reference</th>
              <th className="px-3 py-2.5">Client / Company</th>
              <th className="px-3 py-2.5">Date & Slot</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {appointments.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                  No consultation bookings recorded yet.
                </td>
              </tr>
            ) : (
              appointments.map((a) => (
                <tr key={a.referenceCode || a.id}>
                  <td className="px-3 py-2.5 font-mono text-cyan-400">{a.referenceCode}</td>
                  <td className="px-3 py-2.5">
                    <div className="text-slate-100">{a.fullName}</div>
                    <div className="text-[11px] text-slate-500">{a.companyName} · {a.email}</div>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-200">
                    {a.scheduledDate} · {a.scheduledTimeSlot} ({a.clientTimezone || 'Asia/Manila'})
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-300">{a.status}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleStatus(a.referenceCode, 'confirmed')}
                        className="inline-flex items-center gap-1 rounded border border-emerald-700/70 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-950"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStatus(a.referenceCode, 'cancelled')}
                        className="rounded border border-rose-800/70 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950"
                      >
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
