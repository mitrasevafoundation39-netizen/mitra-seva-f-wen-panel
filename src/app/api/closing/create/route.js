/* ═══════════════════════════════════════════════════════════════════════════
   POST /api/closing/create   —  replaces the onMemberMarriageUpdate trigger

   Why this is no longer a Cloud Function:
   the trigger fired on EVERY member write and re-read the whole members
   collection.  Here the panel calls the route once, deliberately, and the
   fan-out runs in CHUNKS so a 2000-member program never blocks the UI or
   times out.

   Call it repeatedly until `done: true`, passing back `nextCursor`:

     POST { programId, memberId, closingDate, closingGroupId?, ... }
       → { done: false, processed: 1000, nextCursor: "abc", ... }
     POST { ...same, cursor: "abc" }
       → { done: true,  processed: 1240, ... }

   Writes are idempotent: the payment id is always `${closingId}_${payerId}`
   with merge, so re-running never duplicates or double-charges.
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
  parseDDMMYYYY,
  fmtDDMMYYYY,
  fmtYYYYMMDD,
  addDays,
  commitOps,
  toInt,
  clamp,
} from '@/app/api/_lib/apiCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Fields we need from each payer — projection keeps the read payload small. */
const PAYER_FIELDS = [
  'displayName',
  'registrationNumber',
  'applicationNumber',
  'fatherName',
  'photoURL',
  'phone',
  'dateJoin',
  'village',
  'district',
  'addedByName',
  'agentId',
  'status',
  'active_flag',
  'payAmount',
  'marriage_flag',
  'marriage_date',
  'is_hidden',
  'closing_date',
  'memberGroup',
];

export async function POST(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const body = await request.json();
    const {
      programId,
      memberId,
      closingDate,          // DD-MM-YYYY
      closingGroupId = null,
      closingGroupName = null,
      notes = '',
      invitationCardURL = '',
      defaultPayAmount = 200,
      cursor = null,        // resume token for the next chunk
      chunkSize = 800,
    } = body || {};

    if (!programId || !memberId) return fail('programId and memberId required');

    const memberRef = adminDb.doc(`${membersPath(uid, programId)}/${memberId}`);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) return fail(`Member ${memberId} not found`, 404);

    const closingMember = memberSnap.data();

    // The closing date: given on the first call, reused on later chunks.
    const dateStr = closingDate || closingMember.closing_date || closingMember.marriage_date;
    const closingOn = parseDDMMYYYY(dateStr);
    if (!closingOn) return fail(`Invalid closing date: ${dateStr}`);

    /* ── दोहरी closing रोकना ─────────────────────────────────────────────
       सदस्य पहले से closed है और अलग तारीख़ भेजी गई → यह नई closing नहीं,
       Edit है (/api/closing/update)। वही तारीख़ है → अधूरी closing को पूरा
       करना (resume) माना जाता है, member document दोबारा नहीं छुआ जाता। */
    const alreadyClosed = closingMember.marriage_flag === true;
    if (alreadyClosed && !cursor) {
      const existingOn = parseDDMMYYYY(closingMember.closing_date || closingMember.marriage_date);
      if (existingOn && existingOn.getTime() !== closingOn.getTime()) {
        return fail('यह सदस्य पहले से closed है। तारीख़ बदलने के लिए Closing Edit करें।', 409);
      }
    }

    /* ── first chunk: stamp the member and the group ─────────────────────── */
    if (!cursor && !alreadyClosed) {
      const update = {
        marriage_flag: true,
        status: closingMember.status === 'accepted' ? 'accepted' : closingMember.status,
        closing_date: fmtDDMMYYYY(closingOn),
        marriage_date: fmtDDMMYYYY(closingOn),
        closing_date_query: fmtYYYYMMDD(closingOn),
        closing_datetime: closingOn.toISOString(),
        closingAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        closingGroupId: closingGroupId || null,
        closingGroupName: closingGroupName || null,
      };
      if (invitationCardURL) update.invitationCardURL = invitationCardURL;
      if (notes) update.closingNotes = notes;

      await memberRef.update(update);

      if (closingGroupId) {
        const groupRef = adminDb.doc(`${groupsPath(uid, programId)}/${closingGroupId}`);
        const groupSnap = await groupRef.get();
        if (groupSnap.exists) {
          const members = groupSnap.data().members || [];
          if (!members.some((m) => m.memberId === memberId)) {
            members.push({
              memberId,
              displayName: closingMember.displayName || '',
              registrationNumber: closingMember.registrationNumber || '',
              closingDate: fmtDDMMYYYY(closingOn),
            });
            await groupRef.update({
              members,
              memberCount: members.length,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
      }
    }

    /* ── fan-out this chunk of payers ────────────────────────────────────── */
    const size = clamp(toInt(chunkSize, 800), 50, 2000);

    let q = adminDb.collection(membersPath(uid, programId))
      .where('status', '==', 'accepted')
      .orderBy('__name__')
      .select(...PAYER_FIELDS)
      .limit(size);

    if (cursor) q = q.startAfter(cursor);

    const payersSnap = await q.get();

    const dueDate = fmtDDMMYYYY(addDays(new Date(), 30));
    const ops = [];
    let skipped = 0;

    for (const doc of payersSnap.docs) {
      if (doc.id === memberId) continue; // no bill to the closing member
      const payer = doc.data();

      if (payer.active_flag === false || payer.status === 'blocked') { skipped += 1; continue; }

      /* छिपा सदस्य योजना से बाहर है — उससे कोई मायरा नहीं माँगा जाता।
         यह छन्नी query में न लगाकर यहाँ लगाई है: दस्तावेज़ तो पहले ही पढ़े जा
         चुके हैं, इसलिए यह मुफ़्त है और कोई नया composite index नहीं माँगती। */
      if (payer.is_hidden === true) { skipped += 1; continue; }

      // Joined after the closing date → not liable.
      const joined = parseDDMMYYYY(payer.dateJoin);
      if (!joined || joined > closingOn) { skipped += 1; continue; }

      // Already closed on or before this closing → not liable.
      if (payer.marriage_flag === true) {
        const theirClosing = parseDDMMYYYY(payer.marriage_date || payer.closing_date);
        if (theirClosing && theirClosing.getTime() <= closingOn.getTime()) {
          skipped += 1;
          continue;
        }
      }

      ops.push({
        type: 'set',
        merge: true,
        ref: adminDb.doc(`${pendingPath(uid, programId)}/${memberId}_${doc.id}`),
        data: {
          closingMemberId: memberId,
          closingGroupId: closingGroupId || closingMember.closingGroupId || null,
          memberId: doc.id,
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
            currentStatus: payer.status || 'accepted',
          },
          status: 'pending',
          payAmount: payer.payAmount || defaultPayAmount,
          programId,
          delete_flag: false,
          dueDate,
          isClosingMember: false,
          paymentType: 'contribution',
          paymentFor: closingMember.displayName || 'Marriage Case',
          closingRegNo: closingMember.registrationNumber || '',
          closingApplicationNumber: closingMember.applicationNumber || '',
          closingFatherName: closingMember.fatherName || '',
          closing_date: fmtDDMMYYYY(closingOn),
          closing_date_query: fmtYYYYMMDD(closingOn),
          village: closingMember.village || '',
          jati: closingMember.jati || '',
          phone: closingMember.phone || '',
          notes: `Payment for ${closingMember.displayName || ''}'s marriage`.trim(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
      });
    }

    /* ── पहले से बनी entries को कभी न छुएँ ─────────────────────────────
       दोबारा चलाने पर जमा (paid/partial) entry फिर से 'pending' न हो जाए —
       यही duplicate payment की जड़ थी। जो entry पहले से है उसे छोड़ देते हैं। */
    const existingPaths = new Set();
    for (let i = 0; i < ops.length; i += 250) {
      const part = ops.slice(i, i + 250).map((o) => o.ref);
      // eslint-disable-next-line no-await-in-loop
      const snaps = part.length ? await adminDb.getAll(...part, { fieldMask: ['status'] }) : [];
      snaps.forEach((s) => { if (s.exists) existingPaths.add(s.ref.path); });
    }
    const newOps = ops.filter((o) => !existingPaths.has(o.ref.path));
    const alreadyExisting = ops.length - newOps.length;

    const written = await commitOps(newOps);

    const done = payersSnap.size < size;
    const nextCursor = done ? null : payersSnap.docs[payersSnap.docs.length - 1].id;

    return ok({
      done,
      nextCursor,
      scanned: payersSnap.size,
      created: written,
      skipped,
      alreadyExisting,
      closingDate: fmtDDMMYYYY(closingOn),
    });
  } catch (e) {
    console.error('closing/create failed', e);
    return fail(e.message || 'Failed to close member', 500);
  }
}
