/* ═══════════════════════════════════════════════════════════════════════════
   GET /api/closing/stats

   Every dashboard number (कितनी पेमेंट बाक़ी, कितनी जमा, कितना पैसा) comes from
   Firestore AGGREGATION queries — count() and sum() — instead of downloading
   the documents.

   Cost: an aggregation bills 1 document read per 1000 index entries scanned.
   So 200,000 payment_pending docs cost ~200 reads instead of 200,000.
   That is the single biggest change in this rewrite.

   Filters (all optional, combinable):
     programId        (required)
     closingMemberId  किस closing की
     closingGroupId   किस ग्रुप की
     agentId          किस कार्यकर्ता के सदस्यों की
     memberId         किस सदस्य की
     from / to        closing_date range as YYYY-MM-DD
   ═══════════════════════════════════════════════════════════════════════════ */

import { AggregateField } from 'firebase-admin/firestore';
import {
  adminDb,
  requireUser,
  ok,
  fail,
  pendingPath,
  membersPath,
} from '@/app/api/_lib/apiCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Build the base payment_pending query from the request filters. */
function buildQuery(uid, params) {
  let q = adminDb.collection(pendingPath(uid, params.programId))
    .where('delete_flag', '==', false);

  if (params.closingMemberId) q = q.where('closingMemberId', '==', params.closingMemberId);
  if (params.closingGroupId) q = q.where('closingGroupId', '==', params.closingGroupId);
  if (params.memberId) q = q.where('memberId', '==', params.memberId);
  if (params.agentId) q = q.where('memberDetails.agentId', '==', params.agentId);
  if (params.from) q = q.where('closing_date_query', '>=', params.from);
  if (params.to) q = q.where('closing_date_query', '<=', params.to);

  return q;
}

/** count + sum(payAmount) in ONE aggregation round-trip. */
async function agg(query) {
  const snap = await query
    .aggregate({ count: AggregateField.count(), amount: AggregateField.sum('payAmount') })
    .get();
  const d = snap.data();
  return { count: d.count || 0, amount: d.amount || 0 };
}

export async function GET(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const { searchParams } = new URL(request.url);
    const params = {
      programId: searchParams.get('programId'),
      closingMemberId: searchParams.get('closingMemberId') || null,
      closingGroupId: searchParams.get('closingGroupId') || null,
      memberId: searchParams.get('memberId') || null,
      agentId: searchParams.get('agentId') || null,
      from: searchParams.get('from') || null,
      to: searchParams.get('to') || null,
    };

    if (!params.programId) return fail('programId required');

    const base = buildQuery(uid, params);

    // Three tiny aggregation queries, fired together.
    const [all, pending, paid] = await Promise.all([
      agg(base),
      agg(base.where('status', '==', 'pending')),
      agg(base.where('status', '==', 'paid')),
    ]);

    // Member headcount is also an aggregation — no member documents downloaded.
    let members = null;
    if (searchParams.get('withMembers') === '1') {
      let mq = adminDb.collection(membersPath(uid, params.programId))
        .where('delete_flag', '==', false)
        .where('active_flag', '==', true);
      if (params.agentId) mq = mq.where('agentId', '==', params.agentId);

      const [total, accepted, closed] = await Promise.all([
        mq.count().get(),
        mq.where('status', '==', 'accepted').count().get(),
        mq.where('marriage_flag', '==', true).count().get(),
      ]);

      members = {
        total: total.data().count,
        accepted: accepted.data().count,
        closed: closed.data().count,
      };
    }

    return ok({
      filters: params,
      stats: {
        total: all.count,
        totalAmount: all.amount,
        pending: pending.count,
        pendingAmount: pending.amount,
        paid: paid.count,
        paidAmount: paid.amount,
        collectionRate: all.count ? Math.round((paid.count / all.count) * 100) : 0,
      },
      members,
    });
  } catch (e) {
    console.error('closing/stats failed', e);
    return fail(e.message || 'Failed to load stats', 500);
  }
}
