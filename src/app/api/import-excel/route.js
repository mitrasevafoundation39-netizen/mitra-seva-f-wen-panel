import { NextResponse } from "next/server";
import crypto from "crypto";
import admin from "../admin";
import { Timestamp, FieldValue } from "firebase-admin/firestore";
import { decimalAge, dmyToDate, computeFees, parseDate } from "@/lib/excelImport";

export const runtime = "nodejs";
export const maxDuration = 300;

const db = admin.firestore();
const auth = admin.auth();
const MAX_RECORDS_PER_CALL = 300;

async function getUid(req) {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return null;
  try {
    const decoded = await auth.verifyIdToken(token);
    return decoded.uid;
  } catch {
    return null;
  }
}

const unauthorized = () => NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });

const personKey = (d) =>
  [d.displayName, d.fatherName, d.bobDate].map((s) => String(s || "").replace(/\s+/g, "").toLowerCase()).join("|");

function generatePassword(displayName, dob) {
  const first = String(displayName || "").trim().split(" ")[0].toLowerCase().slice(0, 5);
  const year = String(dob || "").split("-")[2];
  return first && year?.length === 4 ? `${first}${year}` : "Member@123";
}

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");

function matchLocation(program, data) {
  const groups = program.locationGroups || [];
  if (!groups.length) return null;
  const hay = norm([data.village, data.currentAddress, data.city, data.district].join(" "));
  const found = groups.find((g) => g.location && hay.includes(norm(g.location)));
  return found || groups[0];
}

/**
 * Validate + enrich records against the program (age group, fees, duplicates, agent).
 * Returns [{ rowNo, status: 'ready'|'skip', reasons[], warnings[], doc? }]
 */
async function evaluate({ uid, programId, program, records, agentAssignments, options }) {
  const membersCol = db.collection(`users/${uid}/programs/${programId}/members`);
  const existingSnap = await membersCol.select("aadhaarNo", "displayName", "fatherName", "bobDate", "delete_flag").get();
  const existingAadhaar = new Set();
  const existingPerson = new Set();
  existingSnap.forEach((d) => {
    const x = d.data();
    if (x.delete_flag) return;
    if (x.aadhaarNo) existingAadhaar.add(String(x.aadhaarNo).replace(/\D/g, ""));
    existingPerson.add(personKey(x));
  });

  const agentsSnap = await db.collection(`users/${uid}/agents`).get();
  const agents = new Map();
  agentsSnap.forEach((d) => agents.set(d.id, { id: d.id, ...d.data() }));

  const ageGroups = program.ageGroups || [];
  const seenAadhaar = new Set();
  const seenPerson = new Set();

  return records.map((r) => {
    const d = { ...(r.data || {}) };
    const reasons = [];
    const warnings = [...(r.warnings || [])];

    // Re-validate the essentials server-side.
    d.displayName = String(d.displayName || "").trim();
    d.bobDate = parseDate(d.bobDate);
    d.dateJoin = parseDate(d.dateJoin);
    if (!d.displayName) reasons.push("नाम नहीं है");
    if (!d.bobDate) reasons.push("जन्म तारीख गलत/खाली");
    if (!d.dateJoin) reasons.push("सदस्यता तारीख गलत/खाली");
    for (const e of r.errors || []) if (!reasons.includes(e)) reasons.push(e);

    const aad = String(d.aadhaarNo || "").replace(/\D/g, "");
    if (aad.length === 12) {
      if (existingAadhaar.has(aad)) reasons.push("यह आधार इस योजना में पहले से मौजूद है");
      else if (seenAadhaar.has(aad)) reasons.push("डुप्लिकेट आधार (इसी फ़ाइल में)");
    }
    const pk = personKey(d);
    if (d.displayName && d.bobDate) {
      if (!aad && existingPerson.has(pk)) reasons.push("यही नाम + पिता + जन्म तारीख पहले से मौजूद है");
      else if (!aad && seenPerson.has(pk)) reasons.push("डुप्लिकेट सदस्य (इसी फ़ाइल में)");
    }

    let age = null;
    let ageGroup = null;
    if (d.bobDate && d.dateJoin) {
      age = decimalAge(d.bobDate, d.dateJoin);
      if (age !== null && age >= 0) {
        ageGroup = ageGroups.find((g) => age >= Number(g.startAge) && age < Number(g.endAge)) || null;
        if (!ageGroup) {
          const msg = `उम्र ${Math.floor(age)} वर्ष — योजना के किसी आयु समूह में नहीं`;
          if (options.skipNoAgeGroup) reasons.push(msg);
          else warnings.push(msg);
        }
      }
    }

    if (reasons.length) return { rowNo: r.rowNo, name: d.displayName, status: "skip", reasons, warnings };

    if (aad.length === 12) seenAadhaar.add(aad);
    seenPerson.add(pk);

    const fees = computeFees(d, ageGroup?.joinFee, { commissionCountsAsPaid: options.commissionCountsAsPaid !== false });
    const agentId = r.agentKey ? agentAssignments?.[r.agentKey] || null : null;
    const agent = agentId ? agents.get(agentId) : null;
    if (r.agentKey && !agent) warnings.push(`एजेंट "${r.agentCodeRaw || r.agentNameRaw}" सिस्टम से नहीं जुड़ा — Admin के नाम से जुड़ेगा`);
    const loc = matchLocation(program, d);

    const extraDetails = [];
    if (d.oldMemberNo) extraDetails.push({ label: "पुराना कर्मांक नंबर", value: String(d.oldMemberNo) });
    if (r.agentCodeRaw) extraDetails.push({ label: "एजेंट कोड (Excel)", value: r.agentCodeRaw });
    if (r.agentNameRaw) extraDetails.push({ label: "कार्यकर्ता (Excel)", value: r.agentNameRaw });
    if (d.agentCommission) extraDetails.push({ label: "एजेंट कमीशन", value: String(d.agentCommission) });

    const doc = {
      displayName: d.displayName,
      fatherName: d.fatherName || "",
      motherName: "",
      guardian: d.guardian || "",
      guardianAadhaarNo: "",
      guardianRelation: d.guardianRelation || "",
      gender: d.gender || "",
      jati: d.jati || "",
      gotra: d.gotra || "",
      phone: d.phone || "",
      phoneAlt: d.phoneAlt || "",
      aadhaarNo: aad,
      applicationNumber: String(d.applicationNumber || ""),
      bobDate: d.bobDate,
      dateJoin: d.dateJoin,
      age: Math.floor(age || 0),
      currentAddress: d.currentAddress || "",
      village: d.village || "",
      city: d.city || "",
      district: d.district || "",
      state: d.state || "",
      pinCode: d.pinCode || "",
      programId,
      programName: program.name || "",
      ageGroup: ageGroup?.id || "",
      ageGroupRange: ageGroup ? `${ageGroup.startAge}-${ageGroup.endAge}` : "",
      payAmount: Number(ageGroup?.payAmount) || 0,
      kistAmount: d.kistAmount || 0,
      memberGroup: loc?.groupName || "Group_A",
      locationGroup: loc?.location || "",
      locactionGroupId: loc?.id || "",
      closingMonths: 0,
      membershipClosingDate: null,
      joinFees: fees.total,
      joinFeesDone: fees.done,
      joinFeesTxtId: "",
      joinFeesPaymentType: fees.paid > 0 ? (fees.done ? "full" : "custom") : "",
      joinFeesPaidAmount: fees.paid,
      joinFeesRemainingAmount: fees.remaining,
      agentCommission: d.agentCommission || 0,
      role: "member",
      addedBy: agent ? "agent" : "admin",
      addedByName: agent ? agent.displayName || "" : "Admin",
      agentId: agent ? agent.id : null,
      agentName: agent ? agent.displayName || "" : r.agentNameRaw || null,
      delete_flag: false,
      active_flag: true,
      isBlocked: false,
      marriage_flag: false,
      account_flag: false,
      status: "accepted",
      photoURL: "",
      extraImageURL: "",
      documentFrontURL: "",
      documentBackURL: "",
      guardianDocumentURL: "",
      guardianDocumentBackURL: "",
      extraDetails,
      oldMemberNo: d.oldMemberNo || "",
    };

    return {
      rowNo: r.rowNo,
      name: d.displayName,
      status: "ready",
      reasons,
      warnings,
      summary: {
        age: Math.floor(age || 0),
        ageGroup: doc.ageGroupRange,
        joinFees: fees.total,
        paid: fees.paid,
        remaining: fees.remaining,
        agent: agent?.displayName || "",
        location: doc.locationGroup,
      },
      doc,
    };
  });
}

// ── POST: dry-run preview or real import of one chunk ────────────────────────
export async function POST(req) {
  try {
    const uid = await getUid(req);
    if (!uid) return unauthorized();

    const body = await req.json();
    const { programId, records = [], agentAssignments = {}, options = {}, dryRun = false, batch = {} } = body;
    if (!programId) return NextResponse.json({ success: false, message: "Program is required" }, { status: 400 });
    if (!Array.isArray(records) || !records.length) {
      return NextResponse.json({ success: false, message: "No records" }, { status: 400 });
    }
    if (!dryRun && records.length > MAX_RECORDS_PER_CALL) {
      return NextResponse.json({ success: false, message: `Max ${MAX_RECORDS_PER_CALL} records per request` }, { status: 400 });
    }

    const programRef = db.doc(`users/${uid}/programs/${programId}`);
    const programSnap = await programRef.get();
    if (!programSnap.exists) return NextResponse.json({ success: false, message: "Program not found" }, { status: 404 });
    const program = { id: programSnap.id, ...programSnap.data() };

    const results = await evaluate({ uid, programId, program, records, agentAssignments, options });
    const strip = (r) => ({ rowNo: r.rowNo, name: r.name, status: r.status, reasons: r.reasons, warnings: r.warnings, summary: r.summary });

    if (dryRun) {
      return NextResponse.json({ success: true, dryRun: true, results: results.map(strip) });
    }

    const ready = results.filter((r) => r.status === "ready");
    const batchId = String(batch.id || crypto.randomUUID()).replace(/[^\w-]/g, "");
    const batchRef = db.doc(`users/${uid}/importBatches/${batchId}`);
    const batchSnap = await batchRef.get();
    const prevBatch = batchSnap.exists ? batchSnap.data() : null;
    if (prevBatch && prevBatch.programId !== programId) {
      return NextResponse.json({ success: false, message: "Import batch belongs to another program" }, { status: 400 });
    }
    const batchBase = {
      fileName: batch.fileName || "",
      sheetName: batch.sheetName || "",
      programId,
      programName: program.name || "",
      createdBy: uid,
      status: "completed",
      updatedAt: FieldValue.serverTimestamp(),
      ...(prevBatch ? {} : { createdAt: FieldValue.serverTimestamp() }),
    };

    if (!ready.length) {
      await batchRef.set({ ...batchBase, skipped: FieldValue.increment(results.length) }, { merge: true });
      return NextResponse.json({ success: true, batchId, imported: 0, results: results.map(strip) });
    }

    // Reserve a block of member numbers atomically.
    const firstNumber = await db.runTransaction(async (t) => {
      const snap = await t.get(programRef);
      const current = Number(snap.data().memberCount) || 0;
      t.update(programRef, { memberCount: current + ready.length });
      return current + 1;
    });

    const membersCol = db.collection(`users/${uid}/programs/${programId}/members`);
    const txnCol = db.collection(`users/${uid}/programs/${programId}/joinFeesTransactions`);
    const agentIncrements = {};
    const now = FieldValue.serverTimestamp();
    const written = [];

    let wb = db.batch();
    let ops = 0;
    const flush = async () => {
      if (ops) await wb.commit();
      wb = db.batch();
      ops = 0;
    };

    for (let i = 0; i < ready.length; i++) {
      const r = ready[i];
      const ref = membersCol.doc();
      const joinDate = dmyToDate(r.doc.dateJoin);
      const memberDoc = {
        ...r.doc,
        uid: ref.id,
        memberNumber: firstNumber + i,
        registrationNumber: "R" + crypto.randomInt(100000, 999999),
        importBatchId: batchId,
        importFileName: batch.fileName || "",
        importRowNo: r.rowNo,
        migratedFrom: "excel_import",
        createdAt: joinDate ? Timestamp.fromDate(joinDate) : now,
        updatedAt: now,
      };
      wb.set(ref, memberDoc);
      ops++;

      if (memberDoc.joinFeesPaidAmount > 0) {
        wb.set(txnCol.doc(), {
          memberId: ref.id,
          memberName: memberDoc.displayName,
          registrationNumber: memberDoc.registrationNumber,
          amount: memberDoc.joinFeesPaidAmount,
          paymentMode: "cash",
          transactionId: null,
          note: `पुराना डेटा (Excel import: ${batch.fileName || ""}, row ${r.rowNo})`,
          paymentDate: joinDate || new Date(),
          createdAt: new Date(),
          createdBy: uid,
          agentId: memberDoc.agentId || null,
          createdByName: memberDoc.agentId ? memberDoc.addedByName : "Admin",
          importBatchId: batchId,
        });
        ops++;
      }
      if (memberDoc.agentId) agentIncrements[memberDoc.agentId] = (agentIncrements[memberDoc.agentId] || 0) + 1;
      written.push({ rowNo: r.rowNo, id: ref.id, memberNumber: memberDoc.memberNumber, registrationNumber: memberDoc.registrationNumber, doc: memberDoc });
      if (ops >= 400) await flush();
    }

    for (const [agentId, n] of Object.entries(agentIncrements)) {
      wb.update(db.doc(`users/${uid}/agents/${agentId}`), { [`programCounts.${programId}`]: FieldValue.increment(n) });
      ops++;
      if (ops >= 400) await flush();
    }

    const batchData = {
      ...batchBase,
      imported: FieldValue.increment(ready.length),
      skipped: FieldValue.increment(results.length - ready.length),
      memberNumberFrom: prevBatch?.memberNumberFrom || firstNumber,
      memberNumberTo: firstNumber + ready.length - 1,
    };
    wb.set(batchRef, batchData, { merge: true });
    ops++;
    await flush();

    /* ── खुली closings में नए सदस्यों की किस्त entry ─────────────────────
       पहले यह onNewMemberAcceptedSync (Cloud Function) अपने-आप करता था; वह
       अब बंद है, इसलिए यहीं एक बार सारी खुली (आज या आगे की तारीख़ वाली)
       closings पढ़कर entry बनाते हैं। importBatchId साथ रखते हैं ताकि
       Revert पर ये entries भी हटें। */
    let closingEntries = 0;
    try {
      const today = new Date();
      const p2 = (n) => String(n).padStart(2, "0");
      const todayQ = `${today.getFullYear()}-${p2(today.getMonth() + 1)}-${p2(today.getDate())}`;
      const openSnap = await membersCol
        .where("marriage_flag", "==", true)
        .where("closing_date_query", ">=", todayQ)
        .select("displayName", "registrationNumber", "applicationNumber", "fatherName", "closing_date",
          "closing_date_query", "closingGroupId", "village", "jati", "phone")
        .get();
      if (!openSnap.empty) {
        const pendingCol = db.collection(`users/${uid}/programs/${programId}/payment_pending`);
        const due = new Date(Date.now() + 30 * 86400000);
        const dueDate = `${p2(due.getDate())}-${p2(due.getMonth() + 1)}-${due.getFullYear()}`;
        for (const w of written) {
          const joined = dmyToDate(w.doc.dateJoin);
          for (const c of openSnap.docs) {
            const cl = c.data();
            const closingOn = dmyToDate(cl.closing_date);
            if (joined && closingOn && joined > closingOn) continue;
            wb.set(pendingCol.doc(`${c.id}_${w.id}`), {
              closingMemberId: c.id,
              closingGroupId: cl.closingGroupId || null,
              memberId: w.id,
              memberDetails: {
                displayName: w.doc.displayName || "N/A",
                registrationNumber: w.registrationNumber || "N/A",
                applicationNumber: w.doc.applicationNumber || "N/A",
                fatherName: w.doc.fatherName || "N/A",
                photoURL: "",
                phone: w.doc.phone || "N/A",
                dateJoin: w.doc.dateJoin || "N/A",
                village: w.doc.village || "N/A",
                district: w.doc.district || "N/A",
                addedByName: w.doc.addedByName || "N/A",
                agentId: w.doc.agentId || "",
                memberGroup: w.doc.memberGroup || "",
                currentStatus: "accepted",
              },
              status: "pending",
              payAmount: w.doc.payAmount || 200,
              programId,
              delete_flag: false,
              dueDate,
              isClosingMember: false,
              paymentType: "contribution",
              paymentFor: cl.displayName || "Marriage Case",
              closingRegNo: cl.registrationNumber || "",
              closingApplicationNumber: cl.applicationNumber || "",
              closingFatherName: cl.fatherName || "",
              closing_date: cl.closing_date || "",
              closing_date_query: cl.closing_date_query || "",
              village: cl.village || "",
              jati: cl.jati || "",
              phone: cl.phone || "",
              notes: `Sync for existing closing: ${cl.displayName || ""}`.trim(),
              importBatchId: batchId,
              createdAt: now,
              updatedAt: now,
            });
            ops++;
            closingEntries++;
            if (ops >= 400) await flush();
          }
        }
        await flush();
      }
    } catch (syncErr) {
      console.error("IMPORT closing sync error", syncErr.message);
    }

    // Optional: create login accounts (slow — one Auth call per member).
    let accountsCreated = 0;
    if (options.createAccounts) {
      for (const w of written) {
        try {
          const password = generatePassword(w.doc.displayName, w.doc.bobDate);
          const email = `${w.registrationNumber}@gmail.com`;
          await auth.createUser({ uid: w.id, email, emailVerified: true, displayName: w.doc.displayName, password });
          await auth.setCustomUserClaims(w.id, { role: "member", programId, createdBy: uid, displayName: w.doc.displayName, email });
          await membersCol.doc(w.id).update({ account_flag: true, password });
          accountsCreated++;
        } catch (e) {
          console.error("IMPORT account error", w.id, e.message);
        }
      }
    }

    const byRow = new Map(written.map((w) => [w.rowNo, w]));
    return NextResponse.json({
      success: true,
      batchId,
      imported: ready.length,
      accountsCreated,
      closingEntries,
      results: results.map((r) => {
        const w = byRow.get(r.rowNo);
        return { ...strip(r), status: w ? "imported" : r.status, memberNumber: w?.memberNumber, registrationNumber: w?.registrationNumber };
      }),
    });
  } catch (error) {
    console.error("IMPORT ERROR:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// ── GET: import history ──────────────────────────────────────────────────────
export async function GET(req) {
  try {
    const uid = await getUid(req);
    if (!uid) return unauthorized();
    const snap = await db.collection(`users/${uid}/importBatches`).orderBy("updatedAt", "desc").limit(50).get();
    const batches = snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        fileName: x.fileName,
        sheetName: x.sheetName,
        programId: x.programId,
        programName: x.programName,
        imported: x.imported || 0,
        skipped: x.skipped || 0,
        status: x.status,
        memberNumberFrom: x.memberNumberFrom,
        memberNumberTo: x.memberNumberTo,
        createdAt: x.createdAt?.toDate?.()?.toISOString() || null,
        revertedCount: x.revertedCount || 0,
      };
    });
    return NextResponse.json({ success: true, batches });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// ── DELETE: revert one import batch ──────────────────────────────────────────
export async function DELETE(req) {
  try {
    const uid = await getUid(req);
    if (!uid) return unauthorized();
    const { batchId } = await req.json();
    if (!batchId) return NextResponse.json({ success: false, message: "batchId required" }, { status: 400 });

    const batchRef = db.doc(`users/${uid}/importBatches/${batchId}`);
    const batchSnap = await batchRef.get();
    if (!batchSnap.exists) return NextResponse.json({ success: false, message: "Import not found" }, { status: 404 });
    const b = batchSnap.data();
    const programRef = db.doc(`users/${uid}/programs/${b.programId}`);

    const members = await db.collection(`users/${uid}/programs/${b.programId}/members`).where("importBatchId", "==", batchId).get();
    const txns = await db.collection(`users/${uid}/programs/${b.programId}/joinFeesTransactions`).where("importBatchId", "==", batchId).get();
    // import के समय खुली closings में बनी entries — सिर्फ़ बाकी (pending) वाली हटेंगी,
    // जमा हो चुकी entry का रिकॉर्ड सुरक्षित रहता है।
    const pendings = await db.collection(`users/${uid}/programs/${b.programId}/payment_pending`)
      .where("importBatchId", "==", batchId).where("status", "==", "pending").get();

    let authDeleted = 0;
    const agentDec = {};
    for (const d of members.docs) {
      const x = d.data();
      if (x.agentId) agentDec[x.agentId] = (agentDec[x.agentId] || 0) + 1;
      if (x.account_flag) {
        try { await auth.deleteUser(d.id); authDeleted++; } catch (e) { if (e.code !== "auth/user-not-found") console.error(e.message); }
      }
    }

    const refs = [...members.docs.map((d) => d.ref), ...txns.docs.map((d) => d.ref), ...pendings.docs.map((d) => d.ref)];
    for (let i = 0; i < refs.length; i += 400) {
      const wb = db.batch();
      refs.slice(i, i + 400).forEach((r) => wb.delete(r));
      await wb.commit();
    }

    const wb = db.batch();
    for (const [agentId, n] of Object.entries(agentDec)) {
      wb.update(db.doc(`users/${uid}/agents/${agentId}`), { [`programCounts.${b.programId}`]: FieldValue.increment(-n) });
    }
    await wb.commit().catch((e) => console.error("agent count revert", e.message));

    // Roll back the program counter only if nobody was added after this import.
    await db.runTransaction(async (t) => {
      const snap = await t.get(programRef);
      if (snap.exists && Number(snap.data().memberCount) === Number(b.memberNumberTo) && b.memberNumberFrom) {
        t.update(programRef, { memberCount: Number(b.memberNumberFrom) - 1 });
      }
    });

    await batchRef.update({ status: "reverted", revertedCount: members.size, revertedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ success: true, deletedCount: members.size, transactionsDeleted: txns.size, authDeleted });
  } catch (error) {
    console.error("IMPORT REVERT ERROR:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
