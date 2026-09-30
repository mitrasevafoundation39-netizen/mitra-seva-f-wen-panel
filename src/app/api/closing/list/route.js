/* ═══════════════════════════════════════════════════════════════════════════
   GET /api/closing/list   —  सारी closings (मायरा) की छोटी सूची

   History screen के filter dropdown के लिए। सिर्फ़ ज़रूरी fields, इसलिए सस्ता।

     programId (required), limit (default 200), from / to (YYYY-MM-DD)
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  adminDb,
  requireUser,
  ok,
  fail,
  membersPath,
  groupsPath,
  toInt,
  clamp,
} from '@/app/api/_lib/apiCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const { searchParams } = new URL(request.url);
    const programId = searchParams.get('programId');
    if (!programId) return fail('programId required');

    const limit = clamp(toInt(searchParams.get('limit'), 200), 1, 500);
    const from = searchParams.get('from');
    const to = searchParams.get('to');

    let q = adminDb.collection(membersPath(uid, programId))
      .where('marriage_flag', '==', true);

    if (from) q = q.where('closing_date_query', '>=', from);
    if (to) q = q.where('closing_date_query', '<=', to);

    q = q.orderBy('closing_date_query', 'desc').limit(limit);

    const [closingsSnap, groupsSnap] = await Promise.all([
      q.select(
        'displayName',
        'fatherName',
        'registrationNumber',
        'applicationNumber',
        'closing_date',
        'closing_date_query',
        'closingGroupId',
        'closingGroupName',
        'village',
        'phone'
      ).get(),
      adminDb.collection(groupsPath(uid, programId))
        .select('name', 'memberCount')
        .get(),
    ]);

    return ok({
      closings: closingsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      groups: groupsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (e) {
    console.error('closing/list failed', e);
    return fail(e.message || 'Failed to load closings', 500);
  }
}
