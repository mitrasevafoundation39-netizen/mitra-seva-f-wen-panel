/* ═══════════════════════════════════════════════════════════════════════════
   POST /api/closing/sync-member  —  replaces the onNewMemberAcceptedSync trigger

   The old Cloud Function ran on EVERY write to EVERY member document just to
   discover, almost always, that nothing had changed.  That is pure cost.
   Now the panel calls this once, at the moment a member is actually accepted.

   It creates the member's share for every closing that has not happened yet
   (closing_date_query >= today), which is exactly the old behaviour.

   POST { programId, memberId }
     → { created, closings }
   ═══════════════════════════════════════════════════════════════════════════ */

import {
  adminDb,
  FieldValue,
  requireUser,
  ok,
  fail,
  membersPath,
  pendingPath,
  parseDDMMYYYY,
  fmtDDMMYYYY,
  fmtYYYYMMDD,
  addDays,
  commitOps,
} from '@/app/api/_lib/apiCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const { programId, memberId, defaultPayAmount = 200 } = (await request.json()) || {};
    if (!programId || !memberId) return fail('programId and memberId required');

    const memberRef = adminDb.doc(`${membersPath(uid, programId)}/${memberId}`);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) return fail(`Member ${memberId} not found`, 404);

    const payer = memberSnap.data();
    if (payer.status !== 'accepted') {
      return ok({ created: 0, closings: 0, skipped: 'member is not accepted' });
    }
    /* छिपा सदस्य — न उससे माँगना है, न उसके लिए entries बनानी हैं। */
    if (payer.is_hidden === true) {
      return ok({ created: 0, closings: 0, skipped: 'member is hidden' });
    }

    const joined = parseDDMMYYYY(payer.dateJoin);
    const today = fmtYYYYMMDD(new Date());

    // Only closings that have not happened yet.
    const activeSnap = await adminDb.collection(membersPath(uid, programId))
      .where('marriage_flag', '==', true)
      .where('closing_date_query', '>=', today)
      .select(
        'displayName',
        'registrationNumber',
        'applicationNumber',
        'fatherName',
        'closing_date',
        'closing_date_query',
        'closingGroupId',
        'village',
        'jati',
        'phone',
        'is_hidden'
      )
      .get();

    if (activeSnap.empty) return ok({ created: 0, closings: 0 });

    const dueDate = fmtDDMMYYYY(addDays(new Date(), 30));
    const ops = [];

    for (const doc of activeSnap.docs) {
      if (doc.id === memberId) continue;
      const closing = doc.data();

      // छिपे सदस्य के मायरे के लिए किसी से पैसा नहीं माँगा जाता
      if (closing.is_hidden === true) continue;

      // Joined after that closing date → not liable for it.
      const closingOn = parseDDMMYYYY(closing.closing_date);
      if (joined && closingOn && joined > closingOn) continue;

      ops.push({
        type: 'set',
        merge: true,
        ref: adminDb.doc(`${pendingPath(uid, programId)}/${doc.id}_${memberId}`),
        data: {
          closingMemberId: doc.id,
          closingGroupId: closing.closingGroupId || null,
          memberId,
          memberDetails: {
            displayName: payer.displayName || 'N/A',
            registrationNumber: payer.registrationNumber || 'N/A',
            applicationNumber: payer.applicationNumber || 'N/A',
            fatherName: payer.fatherName || 'N/A',
            photoURL: payer.photoURL || '',
            phone: payer.phone || 'N/A',
            dateJoin: payer.dateJoin || 'N/A',
            village: payer.village || 'N/A',
            district: payer.district || 'N/A',
            addedByName: payer.addedByName || 'N/A',
            agentId: payer.agentId || '',
            memberGroup: payer.memberGroup || '',
            currentStatus: 'accepted',
          },
          status: 'pending',
          payAmount: payer.payAmount || defaultPayAmount,
          programId,
          delete_flag: false,
          dueDate,
          isClosingMember: false,
          paymentType: 'contribution',
          paymentFor: closing.displayName || 'Marriage Case',
          closingRegNo: closing.registrationNumber || '',
          closingApplicationNumber: closing.applicationNumber || '',
          closingFatherName: closing.fatherName || '',
          closing_date: closing.closing_date || '',
          closing_date_query: closing.closing_date_query || '',
          village: closing.village || '',
          jati: closing.jati || '',
          phone: closing.phone || '',
          notes: `Sync for existing closing: ${closing.displayName || ''}`.trim(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
      });
    }

    // पहले से बनी entry (ख़ासकर जमा हो चुकी) को दोबारा 'pending' न करें
    const existingPaths = new Set();
    for (let i = 0; i < ops.length; i += 250) {
      const part = ops.slice(i, i + 250).map((o) => o.ref);
      // eslint-disable-next-line no-await-in-loop
      const snaps = part.length ? await adminDb.getAll(...part, { fieldMask: ['status'] }) : [];
      snaps.forEach((s) => { if (s.exists) existingPaths.add(s.ref.path); });
    }
    const created = await commitOps(ops.filter((o) => !existingPaths.has(o.ref.path)));
    return ok({ created, closings: activeSnap.size });
  } catch (e) {
    console.error('closing/sync-member failed', e);
    return fail(e.message || 'Failed to sync member', 500);
  }
}
