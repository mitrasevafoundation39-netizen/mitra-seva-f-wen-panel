/* ═══════════════════════════════════════════════════════════════════════════
   API CORE  —  shared helpers for every server route

   Everything here runs with firebase-admin on the server, so the browser
   never reads whole collections directly.  That single change is what stops
   the Firestore bill from growing with the size of `payment_pending`.
   ═══════════════════════════════════════════════════════════════════════════ */

import { NextResponse } from 'next/server';
import admin from '@/app/api/admin';

export const adminDb = admin.firestore();
export const adminAuth = admin.auth();
export const FieldValue = admin.firestore.FieldValue;

/* ── responses ───────────────────────────────────────────────────────────── */

export const ok = (data = {}) => NextResponse.json({ success: true, ...data });

export const fail = (message, status = 400, extra = {}) =>
  NextResponse.json({ success: false, message, ...extra }, { status });

/* ── auth ────────────────────────────────────────────────────────────────── */

/**
 * Verifies the Firebase ID token on the request.
 * Returns { uid } or { error } — never throws.
 */
export async function requireUser(request) {
  const header = request.headers.get('authorization') || request.headers.get('Authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return { uid: null, error: 'Unauthorized — no token' };
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return { uid: decoded.uid, error: null };
  } catch {
    return { uid: null, error: 'Invalid or expired token' };
  }
}

/* ── paths ───────────────────────────────────────────────────────────────── */

export const programPath = (uid, programId) => `users/${uid}/programs/${programId}`;
export const membersPath = (uid, programId) => `${programPath(uid, programId)}/members`;
export const pendingPath = (uid, programId) => `${programPath(uid, programId)}/payment_pending`;
export const txPath = (uid, programId) => `${programPath(uid, programId)}/transactions`;
export const groupsPath = (uid, programId) => `${programPath(uid, programId)}/closing_groups`;
export const agentsPath = (uid) => `users/${uid}/agents`;
export const agentPath = (uid, agentId) => `${agentsPath(uid)}/${agentId}`;

/* कमीशन — दोनों collection योजना के बाहर, खाते के स्तर पर हैं — एक ही एजेंट
   कई योजनाओं में काम करता है, इसलिए उसका बहीखाता एक जगह रहे तो हिसाब साफ़ रहता है। */
export const commissionsPath = (uid) => `users/${uid}/agent_commissions`;
export const payoutsPath = (uid) => `users/${uid}/agent_commission_payouts`;
export const settingsPath = (uid) => `users/${uid}/app_settings`;
export const settingsDoc = (uid) => `${settingsPath(uid)}/general`;

/* ── छिपे सदस्य ────────────────────────────────────────────────

   छिपा सदस्य is_hidden === true से पहचाना जाता है।

   एक ज़रूरी बात: Firestore में `where('is_hidden','==',false)` उन सदस्यों को
   भी छोड़ देता है जिनमें यह खाना ही नहीं है — यानी पुराने सारे सदस्य
   सूची से गायब हो जाएंगे। इसलिए यह छन्नी तब ही लगती है जब योजना के
   दस्तावेज़ पर hiddenReady === true हो — यानी backfill एक बार पूरा चल
   चुका हो (/api/members/reindex)। तब तक सब कुल दिखता रहता है। */

const READY_TTL = 60_000;
const readyCache = new Map(); // `${uid}/${programId}` -> { value, at }

/**
 * backfill पूरा हुआ या नहीं।
 *
 * यह हर route पर पूछा जाता है, इसलिए मिनट भर याद रख लेते हैं — वरना हर
 * सूची, हर गिनती के साथ एक बेकार read जुड़ता रहेगा। एक बार true हो जाए
 * तो यह कभी वापस false नहीं होता, इसलिए पुराना जवाब नुक़सान नहीं करता।
 */
export async function hiddenReady(uid, programId) {
  const key = `${uid}/${programId}`;
  const hit = readyCache.get(key);
  if (hit && (hit.value === true || Date.now() - hit.at < READY_TTL)) return hit.value;

  try {
    const snap = await adminDb.doc(programPath(uid, programId)).get();
    const value = snap.exists && snap.data().hiddenReady === true;
    readyCache.set(key, { value, at: Date.now() });
    return value;
  } catch {
    /* पढ़ने में गड़बड़ → छन्नी न लगाएँ। छिपा सदस्य दिख जाना बुरा है, पर
       पूरी सूची गायब हो जाना उससे बुरा है। */
    return false;
  }
}

/**
 * सदस्य query पर छिपे/मिटाए गए सदस्यों की छन्नी।
 *   view 'visible' (default) → न मिटाए, न छिपे
 *   view 'hidden'            → सिर्य़ छिपे
 *   view 'all'               → दोनों
 */
export function applyMemberVisibility(q, { view = 'visible', ready = false } = {}) {
  q = q.where('delete_flag', '==', false);
  if (view === 'all') return q;
  if (view === 'hidden') return q.where('is_hidden', '==', true);
  return ready ? q.where('is_hidden', '==', false) : q;
}

/* ── dates ───────────────────────────────────────────────────────────────── */

/** "17-07-2000" → Date, or null. */
export function parseDDMMYYYY(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split('-');
  if (parts.length !== 3) return null;
  const [d, m, y] = parts.map(Number);
  if (!d || !m || !y) return null;
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const fmtDDMMYYYY = (date) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getDate())}-${p(date.getMonth() + 1)}-${date.getFullYear()}`;
};

export const fmtYYYYMMDD = (date) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
};

export const addDays = (date, days) => {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
};

/* ── batching ────────────────────────────────────────────────────────────── */

const BATCH_LIMIT = 450; // Firestore allows 500; leave headroom

/**
 * Apply many writes safely.
 * ops: [{ ref, type: 'set' | 'update' | 'delete', data?, merge? }]
 */
export async function commitOps(ops) {
  let batch = adminDb.batch();
  let n = 0;
  let committed = 0;

  for (const op of ops) {
    if (op.type === 'delete') batch.delete(op.ref);
    else if (op.type === 'update') batch.update(op.ref, op.data);
    else batch.set(op.ref, op.data, { merge: op.merge !== false });

    n += 1;
    if (n >= BATCH_LIMIT) {
      await batch.commit();
      committed += n;
      batch = adminDb.batch();
      n = 0;
    }
  }

  if (n > 0) {
    await batch.commit();
    committed += n;
  }
  return committed;
}

/* ── numbers ─────────────────────────────────────────────────────────────── */

export const toInt = (v, fallback = 0) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
};

export const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

export const toNum = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** पैसे का हिसाब — दो दशमलव तक, फिर से फ़्लोट की गलती न बने। */
export const money = (v) => Math.round((toNum(v) + Number.EPSILON) * 100) / 100;
