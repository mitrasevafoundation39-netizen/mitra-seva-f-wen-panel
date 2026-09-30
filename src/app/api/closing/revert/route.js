/* ═══════════════════════════════════════════════════════════════════════════
   POST /api/closing/revert   —  replaces the revertClosingMember function

   Chunked, exactly like /create, so reverting a closing with thousands of
   payment rows never times out:

     POST { programId, memberId }             → { done:false, deleted:450 }
     POST { programId, memberId, phase, ... } → … until { done:true }

   Safety: a payment that has already been PAID is never deleted unless the
   caller passes `force: true`; otherwise money that was collected would
   silently vanish from the books.
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  adminDb,
  FieldValue,
  requireUser,
  ok,
  fail,
  membersPath,
  pendingPath,
  groupsPath,
  commitOps,
  toInt,
  clamp,
} from '@/app/api/_lib/apiCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const body = await request.json();
    const {
      programId,
      memberId,
      force = false,
      chunkSize = 800,
      finalize = false, // last call: reset the member document
    } = body || {};

    if (!programId || !memberId) return fail('programId and memberId required');

    const memberRef = adminDb.doc(`${membersPath(uid, programId)}/${memberId}`);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) return fail(`Member ${memberId} not found`, 404);

    const size = clamp(toInt(chunkSize, 800), 50, 2000);

    /* ── delete one chunk of this closing's UNPAID payment rows ───────────
       सिर्फ़ 'pending' entries पढ़ी जाती हैं — जमा (paid) और आंशिक (partial)
       entries में पैसा आ चुका है, वे कभी नहीं हटतीं (force=true को छोड़कर)।
       पुराने Cloud Function में यह सुरक्षा नहीं थी — वह जमा entries और इस
       सदस्य की अपनी भरी हुई किस्तें भी मिटा देता था। */
    let delQ = adminDb.collection(pendingPath(uid, programId))
      .where('closingMemberId', '==', memberId);
    if (!force) delQ = delQ.where('status', '==', 'pending');
    const pendingSnap = await delQ.select('status').limit(size).get();

    const ops = pendingSnap.docs.map((doc) => ({ type: 'delete', ref: doc.ref }));
    const deleted = await commitOps(ops);

    const keptSnap = force
      ? null
      : await adminDb.collection(pendingPath(uid, programId))
          .where('closingMemberId', '==', memberId)
          .where('status', 'in', ['paid', 'partial'])
          .count()
          .get();
    const keptPaid = keptSnap ? keptSnap.data().count : 0;

    const moreToDelete = pendingSnap.size === size;

    if (moreToDelete && !finalize) {
      return ok({ done: false, deleted, keptPaid, phase: 'deleting' });
    }

    /* ── last call: detach from group and reset the member ───────────────── */
    const memberData = memberSnap.data();
    const closingGroupId = memberData.closingGroupId;
    const groupUpdate = { removedFromGroup: false };

    if (closingGroupId) {
      const groupRef = adminDb.doc(`${groupsPath(uid, programId)}/${closingGroupId}`);
      const groupSnap = await groupRef.get();
      if (groupSnap.exists) {
        const current = groupSnap.data().members || [];
        const updated = current.filter((m) => m.memberId !== memberId);
        if (updated.length !== current.length) {
          await groupRef.update({
            members: updated,
            memberCount: updated.length,
            updatedAt: FieldValue.serverTimestamp(),
          });
          groupUpdate.removedFromGroup = true;
          groupUpdate.groupName = groupSnap.data().name || '';
          groupUpdate.previousCount = current.length;
          groupUpdate.newCount = updated.length;
        }
      }
    }

    await memberRef.update({
      marriage_flag: false,
      status: 'accepted',
      closing_date: null,
      marriage_date: null,
      closing_date_query: null,
      closing_datetime: null,
      closingAt: null,
      closingNotes: null,
      invitationCardURL: null,
      pdfData: null,
      closingGroupId: null,
      closingGroupName: null,
      updatedAt: FieldValue.serverTimestamp(),
      revertedAt: FieldValue.serverTimestamp(),
    });

    return ok({
      done: true,
      deleted,
      keptPaid,
      groupUpdate,
      message: keptPaid
        ? `Closing वापस लिया गया। ${deleted} entry हटाई, ${keptPaid} पहले से जमा थीं इसलिए रखी गईं (force=true से वे भी हटेंगी)।`
        : `Closing वापस लिया गया। ${deleted} payment entry हटाई गईं।`,
    });
  } catch (e) {
    console.error('closing/revert failed', e);
    return fail(e.message || 'Failed to revert closing', 500);
  }
}
