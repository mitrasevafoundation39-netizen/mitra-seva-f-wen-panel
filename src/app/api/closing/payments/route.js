/* ═══════════════════════════════════════════════════════════════════════════
   GET /api/closing/payments   —  paginated, server-filtered history

   The old screens downloaded the whole payment_pending collection and then
   filtered in the browser.  This route does the opposite: Firestore filters,
   Firestore sorts, and only ONE page (default 50 docs) ever leaves the
   database.  Paging uses a cursor, so page 40 costs exactly as much as page 1.

   Query params
     programId       (required)
     status          pending | paid
     closingMemberId | closingGroupId | memberId | agentId
     from / to       YYYY-MM-DD on closing_date_query
     search          registration / application no. or phone (exact-prefix)
     limit           default 50, max 200
     cursor          `startAfter` document id from the previous page
     order           createdAt | closing_date_query   (default createdAt)
     dir             asc | desc                       (default desc)
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  adminDb,
  requireUser,
  ok,
  fail,
  pendingPath,
  toInt,
  clamp,
} from '@/app/api/_lib/apiCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Only the fields the list actually shows — smaller payload, faster page. */
const LIST_FIELDS = [
  'closingMemberId',
  'closingGroupId',
  'memberId',
  'memberDetails',
  'status',
  'payAmount',
  'dueDate',
  'closing_date',
  'closing_date_query',
  'paymentFor',
  'closingRegNo',
  'closingApplicationNumber',
  'closingFatherName',
  'village',
  'jati',
  'phone',
  'paymentType',
  'paidAt',
  'paidAmount',
  'paymentDate',
  'paymentMethod',
  'onlineReference',
  'transactionId',
  'receiptNo',
  'closingGroupName',
  'createdAt',
];

export async function GET(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const { searchParams } = new URL(request.url);
    const programId = searchParams.get('programId');
    if (!programId) return fail('programId required');

    const limit = clamp(toInt(searchParams.get('limit'), 50), 1, 200);
    const order = searchParams.get('order') === 'closing_date_query'
      ? 'closing_date_query'
      : 'createdAt';
    const dir = searchParams.get('dir') === 'asc' ? 'asc' : 'desc';

    let q = adminDb.collection(pendingPath(uid, programId))
      .where('delete_flag', '==', false);

    const status = searchParams.get('status');
    if (status) q = q.where('status', '==', status);

    const closingMemberId = searchParams.get('closingMemberId');
    if (closingMemberId) q = q.where('closingMemberId', '==', closingMemberId);

    const closingGroupId = searchParams.get('closingGroupId');
    if (closingGroupId) q = q.where('closingGroupId', '==', closingGroupId);

    const memberId = searchParams.get('memberId');
    if (memberId) q = q.where('memberId', '==', memberId);

    const agentId = searchParams.get('agentId');
    if (agentId) q = q.where('memberDetails.agentId', '==', agentId);

    const from = searchParams.get('from');
    const to = searchParams.get('to');
    if (from) q = q.where('closing_date_query', '>=', from);
    if (to) q = q.where('closing_date_query', '<=', to);

    // An exact registration / application number is a cheap equality lookup.
    const search = (searchParams.get('search') || '').trim();
    if (search) {
      const field = /^\d{6,}$/.test(search)
        ? 'memberDetails.phone'
        : 'memberDetails.registrationNumber';
      q = q.where(field, '==', search);
    }

    // A range filter must be ordered by the same field first.
    if (from || to) {
      q = q.orderBy('closing_date_query', dir);
      if (order !== 'closing_date_query') q = q.orderBy(order, dir);
    } else {
      q = q.orderBy(order, dir);
    }

    const cursor = searchParams.get('cursor');
    if (cursor) {
      const cursorSnap = await adminDb
        .doc(`${pendingPath(uid, programId)}/${cursor}`)
        .get();
      if (cursorSnap.exists) q = q.startAfter(cursorSnap);
    }

    const snap = await q.select(...LIST_FIELDS).limit(limit + 1).get();

    const docs = snap.docs.slice(0, limit);
    const hasMore = snap.docs.length > limit;

    return ok({
      rows: docs.map((d) => ({ id: d.id, ...d.data() })),
      hasMore,
      nextCursor: hasMore ? docs[docs.length - 1].id : null,
      count: docs.length,
    });
  } catch (e) {
    console.error('closing/payments failed', e);
    // A missing composite index is the usual cause — surface it plainly.
    const needsIndex = /index/i.test(e.message || '');
    return fail(
      needsIndex
        ? `Firestore index चाहिए। Console में दिए गए लिंक से index बनाएँ। (${e.message})`
        : e.message || 'Failed to load payments',
      500
    );
  }
}
