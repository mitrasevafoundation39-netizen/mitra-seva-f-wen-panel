/* ═══════════════════════════════════════════════════════════════════════════
   POST /api/closing/update
   —  closing की तारीख़ / ग्रुप बदलने पर सारी payment entries दुरुस्त करना

   क्यों ज़रूरी है:
     payment_pending में closing की तारीख़, ग्रुप और नाम का SNAPSHOT रखा जाता है।
     सिर्फ़ member document बदलने से वे पुराने ही रह जाते हैं — रसीद पर ग़लत
     तारीख़ छपती है और ग्रुप-वार filter ग़लत जोड़ दिखाता है।

     इससे भी बड़ी बात: तारीख़ बदलने पर पात्रता बदलती है।
       तारीख़ आगे  → बीच में जुड़े सदस्यों की entry बननी चाहिए
       तारीख़ पीछे → उसके बाद जुड़े सदस्यों की entry हटनी चाहिए

   सुरक्षा नियम:
     जिस entry का भुगतान हो चुका है (status === 'paid') उसे कभी हटाया नहीं
     जाता — सिर्फ़ उसकी तारीख़/ग्रुप सुधारी जाती है, और वो `keptPaid` में
     गिनकर बताई जाती है। पैसा चुपचाप ग़ायब नहीं होना चाहिए।

   chunked: /create की तरह — जब तक done:false आए, nextCursor के साथ दोबारा भेजें।
   dryRun: true भेजें तो कुछ बदले बिना सिर्फ़ गिनती बताता है।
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

const PAYER_FIELDS = [
  'displayName', 'registrationNumber', 'applicationNumber', 'fatherName',
  'photoURL', 'phone', 'dateJoin', 'village', 'district', 'addedByName',
  'agentId', 'status', 'active_flag', 'payAmount', 'marriage_flag',
  'marriage_date', 'closing_date', 'memberGroup', 'is_hidden',
];

const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

/** क्या यह सदस्य इस closing के लिए ज़िम्मेदार है? */
const isLiable = (payer, closingOn) => {
  // छिपा सदस्य योजना से बाहर है — किसी मायरे का हिस्सा नहीं
  if (payer.is_hidden === true) return false;
  if (payer.active_flag === false || payer.status === 'blocked') return false;
  if (payer.status !== 'accepted') return false;

  const joined = parseDDMMYYYY(payer.dateJoin);
  if (!joined || joined > closingOn) return false;

  if (payer.marriage_flag === true) {
    const own = parseDDMMYYYY(payer.marriage_date || payer.closing_date);
    if (own && own.getTime() <= closingOn.getTime()) return false;
  }
  return true;
};

export async function POST(request) {
  try {
    const { uid, error } = await requireUser(request);
    if (error) return fail(error, 401);

    const body = (await request.json()) || {};
    const {
      programId,
      memberId,
      closingDate = null,          // DD-MM-YYYY — नई तारीख़ (न भेजें तो पुरानी)
      closingGroupId,              // undefined = मत बदलो, null = ग्रुप हटाओ
      closingGroupName = null,
      defaultPayAmount = 200,
      dryRun = false,
      cursor = null,
      chunkSize = 600,
    } = body;

    if (!programId || !memberId) return fail('programId और memberId चाहिए');

    const memberRef = adminDb.doc(`${membersPath(uid, programId)}/${memberId}`);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) return fail(`Member ${memberId} not found`, 404);

    const closingMember = memberSnap.data();
    if (closingMember.marriage_flag !== true) {
      return fail('यह सदस्य अभी closed नहीं है — पहले closing करें');
    }

    const dateStr = closingDate || closingMember.closing_date || closingMember.marriage_date;
    const closingOn = parseDDMMYYYY(dateStr);
    if (!closingOn) return fail(`ग़लत तारीख़: ${dateStr}`);

    const groupChanging = closingGroupId !== undefined;
    const newGroupId = groupChanging ? closingGroupId || null : closingMember.closingGroupId || null;
    const oldGroupId = closingMember.closingGroupId || null;

    /* ── पहली कॉल: member document + ग्रुप ठीक करें ──────────────────────── */
    if (!cursor && !dryRun) {
      const update = {
        closing_date: fmtDDMMYYYY(closingOn),
        marriage_date: fmtDDMMYYYY(closingOn),
        closing_date_query: fmtYYYYMMDD(closingOn),
        closing_datetime: closingOn.toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (groupChanging) {
        update.closingGroupId = newGroupId;
        update.closingGroupName = newGroupId ? closingGroupName || '' : null;
      }
      await memberRef.update(update);

      if (groupChanging && oldGroupId !== newGroupId) {
        // पुराने ग्रुप से हटाएँ
        if (oldGroupId) {
          const oldRef = adminDb.doc(`${groupsPath(uid, programId)}/${oldGroupId}`);
          const oldSnap = await oldRef.get();
          if (oldSnap.exists) {
            const list = (oldSnap.data().members || []).filter((m) => m.memberId !== memberId);
            await oldRef.update({
              members: list,
              memberCount: list.length,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
        // नए ग्रुप में जोड़ें
        if (newGroupId) {
          const newRef = adminDb.doc(`${groupsPath(uid, programId)}/${newGroupId}`);
          const newSnap = await newRef.get();
          if (newSnap.exists) {
            const list = newSnap.data().members || [];
            if (!list.some((m) => m.memberId === memberId)) {
              list.push({
                memberId,
                displayName: closingMember.displayName || '',
                registrationNumber: closingMember.registrationNumber || '',
                closingDate: fmtDDMMYYYY(closingOn),
              });
            }
            await newRef.update({
              members: list,
              memberCount: list.length,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
      }
    }

    /* ── इस chunk के सदस्य ───────────────────────────────────────────────── */
    const size = clamp(toInt(chunkSize, 600), 50, 1500);

    let q = adminDb.collection(membersPath(uid, programId))
      .where('status', '==', 'accepted')
      .orderBy('__name__')
      .select(...PAYER_FIELDS)
      .limit(size);
    if (cursor) q = q.startAfter(cursor);

    const payers = await q.get();
    const payerDocs = payers.docs.filter((d) => d.id !== memberId);

    // हर सदस्य की entry का पता — id हमेशा `${closingId}_${payerId}`
    const refs = payerDocs.map((d) =>
      adminDb.doc(`${pendingPath(uid, programId)}/${memberId}_${d.id}`)
    );

    // मौजूदा entries की सिर्फ़ status पढ़ें (fieldMask से payload छोटा रहता है)
    const existing = new Map();
    for (const group of chunk(refs, 250)) {
      // eslint-disable-next-line no-await-in-loop
      const snaps = await adminDb.getAll(...group, { fieldMask: ['status'] });
      snaps.forEach((s) => existing.set(s.ref.path, s.exists ? (s.get('status') || 'pending') : null));
    }

    /* ── तय करें: जोड़ना, सुधारना, या हटाना ──────────────────────────────── */
    const dueDate = fmtDDMMYYYY(addDays(new Date(), 30));

    // closing का नया विवरण — हर entry में यही snapshot जाता है
    const closingSnapshot = {
      closingGroupId: newGroupId,
      closing_date: fmtDDMMYYYY(closingOn),
      closing_date_query: fmtYYYYMMDD(closingOn),
      paymentFor: closingMember.displayName || 'Marriage Case',
      closingRegNo: closingMember.registrationNumber || '',
      closingApplicationNumber: closingMember.applicationNumber || '',
      closingFatherName: closingMember.fatherName || '',
      village: closingMember.village || '',
      jati: closingMember.jati || '',
      phone: closingMember.phone || '',
      updatedAt: FieldValue.serverTimestamp(),
    };

    const ops = [];
    let added = 0;
    let updated = 0;
    let removed = 0;
    let keptPaid = 0;

    payerDocs.forEach((doc, i) => {
      const payer = doc.data();
      const ref = refs[i];
      const status = existing.get(ref.path); // null = entry है ही नहीं
      const liable = isLiable(payer, closingOn);

      if (liable && status === null) {
        added += 1;
        if (!dryRun) {
          ops.push({
            type: 'set',
            merge: true,
            ref,
            data: {
              ...closingSnapshot,
              closingMemberId: memberId,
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
              notes: `Payment for ${closingMember.displayName || ''}'s marriage`.trim(),
              createdAt: FieldValue.serverTimestamp(),
            },
          });
        }
      } else if (liable && status !== null) {
        // पहले से है — सिर्फ़ closing का विवरण सुधारें।
        // status / payAmount / paidAmount को हाथ नहीं लगाते।
        updated += 1;
        if (!dryRun) ops.push({ type: 'set', merge: true, ref, data: closingSnapshot });
      } else if (!liable && status !== null) {
        if (status === 'paid' || status === 'partial') {
          // पैसा आ चुका है — हटाना नहीं। तारीख़ सुधारकर गिनती में बता देते हैं।
          keptPaid += 1;
          if (!dryRun) ops.push({ type: 'set', merge: true, ref, data: closingSnapshot });
        } else {
          removed += 1;
          if (!dryRun) ops.push({ type: 'delete', ref });
        }
      }
    });

    if (!dryRun) await commitOps(ops);

    const done = payers.size < size;

    return ok({
      done,
      nextCursor: done ? null : payers.docs[payers.docs.length - 1].id,
      dryRun,
      scanned: payerDocs.length,
      added,
      updated,
      removed,
      keptPaid,
      closingDate: fmtDDMMYYYY(closingOn),
      closingGroupId: newGroupId,
      note: keptPaid
        ? `${keptPaid} entry अब पात्र नहीं थीं पर भुगतान हो चुका है — उन्हें रखा गया है, हटाई नहीं।`
        : undefined,
    });
  } catch (e) {
    console.error('closing/update failed', e);
    return fail(e.message || 'Failed to update closing', 500);
  }
}
