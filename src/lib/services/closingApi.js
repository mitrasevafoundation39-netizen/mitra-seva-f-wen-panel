/* ═══════════════════════════════════════════════════════════════════════════
   CLOSING API CLIENT

   Every closing screen should call THESE functions instead of reading
   Firestore from the browser.  That is what keeps the bill down: the browser
   receives one page of rows, never a whole collection.
   ═══════════════════════════════════════════════════════════════════════════ */

import { auth } from '@/lib/firebase';

async function authHeaders() {
  const user = auth.currentUser;
  if (!user) throw new Error('लॉगिन नहीं है');
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function req(path, { method = 'GET', body, params } = {}) {
  const headers = await authHeaders();
  const url = new URL(path, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    });
  }
  const res = await fetch(url.toString(), {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

/* ── dashboard numbers (aggregation — very cheap) ────────────────────────── */

export const getClosingStats = (params) =>
  req('/api/closing/stats', { params });

/* ── closings + groups for the filter dropdowns ──────────────────────────── */

export const getClosingList = (params) =>
  req('/api/closing/list', { params });

/* ── paginated history ───────────────────────────────────────────────────── */

export const getClosingPayments = (params) =>
  req('/api/closing/payments', { params });

/**
 * Walk every page of the history (for exports / PDFs).
 * onPage is called with each batch so the UI can show progress.
 */
export async function getAllClosingPayments(params, onPage) {
  const rows = [];
  let cursor = null;
  let guard = 0;
  do {
    // eslint-disable-next-line no-await-in-loop
    const page = await getClosingPayments({ ...params, limit: 200, cursor });
    rows.push(...page.rows);
    cursor = page.nextCursor;
    onPage?.(rows.length, page);
    guard += 1;
  } while (cursor && guard < 500);
  return rows;
}

/* ── closing a member (chunked, with progress) ───────────────────────────── */

/**
 * Closes a member and creates every payer's share.
 * onProgress({ created, scanned, skipped }) fires after each chunk.
 */
export async function closeMember(payload, onProgress) {
  let cursor = null;
  let created = 0;
  let scanned = 0;
  let skipped = 0;
  let guard = 0;

  do {
    // eslint-disable-next-line no-await-in-loop
    const r = await req('/api/closing/create', {
      method: 'POST',
      body: { ...payload, cursor },
    });
    created += r.created || 0;
    scanned += r.scanned || 0;
    skipped += r.skipped || 0;
    cursor = r.done ? null : r.nextCursor;
    onProgress?.({ created, scanned, skipped });
    guard += 1;
  } while (cursor && guard < 200);

  return { created, scanned, skipped };
}

/* ── closing की तारीख़ / ग्रुप बदलना (chunked) ─────────────────────────────── */

/**
 * तारीख़ या ग्रुप बदलने पर सारी payment entries दुरुस्त करता है —
 * नई entries जोड़ता है, पुरानी सुधारता है, अपात्र हटाता है।
 * जिनका भुगतान हो चुका है वे कभी नहीं हटतीं (keptPaid में गिनी जाती हैं)।
 *
 * पहले dryRun से गिनती देख लेना अच्छा रहता है:
 *   const preview = await updateClosing({ ...payload, dryRun: true });
 */
export async function updateClosing(payload, onProgress) {
  let cursor = null;
  let added = 0;
  let updated = 0;
  let removed = 0;
  let keptPaid = 0;
  let guard = 0;

  do {
    // eslint-disable-next-line no-await-in-loop
    const r = await req('/api/closing/update', {
      method: 'POST',
      body: { ...payload, cursor },
    });
    added += r.added || 0;
    updated += r.updated || 0;
    removed += r.removed || 0;
    keptPaid += r.keptPaid || 0;
    cursor = r.done ? null : r.nextCursor;
    onProgress?.({ added, updated, removed, keptPaid });
    guard += 1;
  } while (cursor && guard < 200);

  return { added, updated, removed, keptPaid };
}

/* ── reverting a closing (chunked) ───────────────────────────────────────── */

export async function revertClosing(payload, onProgress) {
  let deleted = 0;
  let keptPaid = 0;
  let guard = 0;
  let done = false;

  while (!done && guard < 200) {
    // eslint-disable-next-line no-await-in-loop
    const r = await req('/api/closing/revert', { method: 'POST', body: payload });
    deleted += r.deleted || 0;
    keptPaid = r.keptPaid || keptPaid;
    done = r.done;
    onProgress?.({ deleted, keptPaid });
    guard += 1;
  }

  return { deleted, keptPaid };
}

/* ── syncing a newly accepted member into open closings ──────────────────── */

export const syncMemberIntoClosings = (programId, memberId) =>
  req('/api/closing/sync-member', { method: 'POST', body: { programId, memberId } });
