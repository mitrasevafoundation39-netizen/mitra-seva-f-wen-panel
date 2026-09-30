// ─────────────────────────────────────────────────────────────────────────────
// Excel member import — shared helpers (used by the Settings UI and the API).
// Pure JS, no Node/browser-only APIs, so it can run on both sides.
// ─────────────────────────────────────────────────────────────────────────────

// Every field the importer understands. `aliases` are matched against the
// Excel header text (Hindi + English, case / space / punctuation insensitive).
export const IMPORT_FIELDS = [
  { key: "displayName", label: "सदस्य नाम (Name)", required: true,
    aliases: ["सदस्य नाम", "सदस्य का नाम", "नाम", "name", "member name", "full name"] },
  { key: "fatherName", label: "पिता / पति का नाम (Father)",
    aliases: ["माता/ पिता का नाम", "माता पिता का नाम", "पिता का नाम", "पिता/पति का नाम", "पिता", "father name", "father / hus", "father/husband", "father", "husband name"] },
  { key: "bobDate", label: "जन्म तारीख (DOB)", required: true,
    aliases: ["जन्म तारीख", "जन्म तिथि", "जन्मतिथि", "dob", "d.o.b", "date of birth", "birth date"] },
  { key: "dateJoin", label: "सदस्यता तारीख (Join date)", required: true,
    aliases: ["खाता खोलने की तारीख", "खाता खोलने की दिनांक", "सदस्यता तारीख", "जुड़ने की तारीख", "registration date", "join date", "joining date", "date of joining"] },
  { key: "phone", label: "मोबाइल नंबर (Mobile)",
    aliases: ["मोबाइल नंबर", "मोबाइल न", "मोबाइल", "mobile no", "mobile number", "mobile", "phone", "फोन"] },
  { key: "phoneAlt", label: "वैकल्पिक मोबाइल (Alt mobile)",
    aliases: ["alternate mobile no", "alternate mobile", "alt mobile", "वैकल्पिक मोबाइल", "दूसरा मोबाइल"] },
  { key: "aadhaarNo", label: "आधार नंबर (Aadhaar)",
    aliases: ["आधार नंबर", "आधार संख्या", "आधार", "aadhar number", "aadhaar number", "aadhar no", "aadhaar no", "aadhar", "aadhaar"] },
  { key: "gotra", label: "गोत्र / जाति (Gotra)",
    aliases: ["गोत्र", "gotra"] },
  { key: "jati", label: "जाति (Caste)",
    aliases: ["जाति", "jati", "caste", "cast"] },
  { key: "gender", label: "लिंग (Gender)", aliases: ["लिंग", "gender"] },
  { key: "currentAddress", label: "पता (Address)",
    aliases: ["पता", "वर्तमान पता", "address", "current address"] },
  { key: "village", label: "गांव (Village)", aliases: ["गांव", "गाँव", "ग्राम", "gram", "village"] },
  { key: "city", label: "तहसील / शहर (Tehsil)", aliases: ["तहसील", "शहर", "tehsil", "city"] },
  { key: "district", label: "जिला (District)", aliases: ["जिला", "district"] },
  { key: "state", label: "राज्य (State)", aliases: ["राज्य", "state", "sate"] },
  { key: "pinCode", label: "पिन कोड (PIN)", aliases: ["पिन कोड", "पिनकोड", "pin code", "pincode", "pin"] },
  { key: "guardian", label: "वारिस नाम (Nominee)",
    aliases: ["वारिस नाम", "वारिस का नाम", "वारिस", "नॉमिनी", "nominee name", "nominee", "guardian"] },
  { key: "guardianRelation", label: "वारिस संबंध (Relation)",
    aliases: ["वारिस संबंध", "वारिस सम्बन्ध", "संबंध", "nominee relation", "relation"] },
  { key: "oldMemberNo", label: "पुराना कर्मांक (Old No.)",
    aliases: ["कर्मांक नंबर", "कर्मांक", "क्रमांक नंबर", "क्रमांक", "member no", "member number"] },
  { key: "applicationNumber", label: "आवेदन नंबर (Application No.)",
    aliases: ["आवेदन नंबर", "आवेदन संख्या", "फॉर्म नंबर", "application number", "application no", "app no", "form no"] },
  { key: "agentCode", label: "एजेंट कोड (Agent code)",
    aliases: ["एजेंट कोड", "agent code", "agent id"] },
  { key: "agentName", label: "कार्यकर्ता / एजेंट नाम (Agent name)",
    aliases: ["कार्यकर्ता नाम", "कार्यकर्ता", "एजेंट नाम", "एजेंट", "agent name", "agent"] },
  { key: "joinFees", label: "सदस्य फीस (Join fee)",
    aliases: ["सदस्य फीस", "सदस्यता फीस", "फीस", "registration amount", "join fees", "join fee"] },
  { key: "agentCommission", label: "एजेंट कमीशन (Commission)",
    aliases: ["एजेंट कमीशन", "कमीशन", "agent commission", "commission"] },
  { key: "paidAmount", label: "जमा फीस (Paid)",
    aliases: ["जमा फीस", "जमा राशि", "जमा", "paid amount", "paid"] },
  { key: "remainingAmount", label: "शेष फीस (Balance)",
    aliases: ["शेष फीस", "शेष राशि", "बकाया", "शेष", "remaining", "balance", "due"] },
  { key: "kistAmount", label: "किस्त / प्रीमियम (Premium)", aliases: ["किस्त", "premium", "kist"] },
  { key: "age", label: "उम्र (Age)", aliases: ["उम्र", "आयु", "age"] },
];

export const FIELD_BY_KEY = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, f]));

export const normHeader = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\s.\-_/\\:()\[\]%०-९0-9]+/g, "")
    .trim();

const ALIAS_INDEX = IMPORT_FIELDS.map((f) => ({ key: f.key, aliases: f.aliases.map(normHeader).filter(Boolean) }));

/** Score how well a header cell matches a field (0 = no match). */
function scoreHeader(header, aliases) {
  const h = normHeader(header);
  if (!h) return 0;
  let best = 0;
  for (const a of aliases) {
    if (h === a) return 1000;
    if (a.length >= 3 && h.includes(a)) best = Math.max(best, a.length);
  }
  return best;
}

// ── cell value helpers ───────────────────────────────────────────────────────

/** Cells arrive from the parse API as primitives, or {$date:"YYYY-MM-DD"}. */
export function cellText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && v.$date) {
    const [y, m, d] = v.$date.split("-");
    return `${d}-${m}-${y}`;
  }
  return String(v).replace(/\s+/g, " ").trim();
}

const pad = (n) => String(n).padStart(2, "0");

function validYMD(y, m, d) {
  if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${pad(d)}-${pad(m)}-${y}`;
}

/** Returns "DD-MM-YYYY" or null. Handles real dates, Excel serials, and messy text like "01-01-1999." / "01\01\2005". */
export function parseDate(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "object" && v.$date) {
    const [y, m, d] = v.$date.split("-").map(Number);
    return validYMD(y, m, d);
  }
  if (typeof v === "number") {
    if (v > 1000 && v < 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return validYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
    return null;
  }
  let s = String(v).trim();
  if (!s || /^#/.test(s)) return null;
  s = s.replace(/[\\/.\s,]+/g, "-").replace(/^-+|-+$/g, "").replace(/-+/g, "-");
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return validYMD(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) {
      const curYY = new Date().getFullYear() % 100;
      y = y > curYY ? 1900 + y : 2000 + y;
    }
    return validYMD(y, +m[2], +m[1]);
  }
  m = s.match(/^(\d{2})(\d{2})(\d{4})$/); // 01012005
  if (m) return validYMD(+m[3], +m[2], +m[1]);
  return null;
}

export function dmyToDate(dmy) {
  if (!dmy) return null;
  const [d, m, y] = dmy.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Decimal age (years) at a given date — same idea as the Add Member form. */
export function decimalAge(dobDmy, atDmy) {
  const b = dmyToDate(dobDmy);
  const a = dmyToDate(atDmy);
  if (!b || !a) return null;
  let years = a.getUTCFullYear() - b.getUTCFullYear();
  const anniv = new Date(Date.UTC(b.getUTCFullYear() + years, b.getUTCMonth(), b.getUTCDate()));
  if (anniv > a) years -= 1;
  const last = new Date(Date.UTC(b.getUTCFullYear() + years, b.getUTCMonth(), b.getUTCDate()));
  const next = new Date(Date.UTC(b.getUTCFullYear() + years + 1, b.getUTCMonth(), b.getUTCDate()));
  return years + (a - last) / (next - last);
}

export function cleanPhone(v) {
  let s = cellText(v).replace(/\D/g, "");
  if (s.length === 12 && s.startsWith("91")) s = s.slice(2);
  if (s.length === 11 && s.startsWith("0")) s = s.slice(1);
  return s;
}

export const isValidPhone = (s) => /^[6-9]\d{9}$/.test(s);

export const cleanAadhaar = (v) => cellText(v).replace(/\D/g, "");

export function parseAmount(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  const s = String(v).replace(/[,₹\s]/g, "").toLowerCase();
  if (!s) return null;
  if (["free", "फ्री", "offer", "0ffer", "ऑफर"].includes(s)) return 0;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

const cleanName = (v) => cellText(v).replace(/\s+/g, " ").trim();

// State detection from a free-text address (values match lib/staticData.js).
const STATE_HINTS = [
  { value: "rajasthan", words: ["राजस्थान", "राज", "rajasthan", "raj"] },
  { value: "gujarat", words: ["गुजरात", "गुज", "gujarat", "guj"] },
  { value: "maharashtra", words: ["महाराष्ट्र", "maharashtra", "mh"] },
];
export function detectState(text) {
  const words = cellText(text).toLowerCase().split(/[\s,.\-]+/).filter(Boolean);
  for (const s of STATE_HINTS) if (words.some((w) => s.words.includes(w))) return s.value;
  return "";
}

// ── sheet structure helpers ──────────────────────────────────────────────────

/** Find the header row (0-based) in the first 30 rows. */
export function detectHeaderRow(rows) {
  let best = { idx: 0, score: 0 };
  const limit = Math.min(rows.length, 30);
  for (let i = 0; i < limit; i++) {
    const row = rows[i] || [];
    let score = 0;
    for (const cell of row) {
      if (typeof cell !== "string") continue;
      if (ALIAS_INDEX.some((f) => scoreHeader(cell, f.aliases) > 0)) score++;
    }
    if (score > best.score) best = { idx: i, score };
  }
  return best.score >= 2 ? best.idx : 0;
}

/** Auto-map header cells → field keys. Returns { fieldKey: columnIndex }. */
export function autoMapColumns(headers, sampleRows = []) {
  const candidates = [];
  headers.forEach((h, col) => {
    ALIAS_INDEX.forEach((f) => {
      const s = scoreHeader(h, f.aliases);
      if (s > 0) candidates.push({ col, key: f.key, s });
    });
  });
  candidates.sort((a, b) => b.s - a.s);
  const mapping = {};
  const usedCols = new Set();
  for (const c of candidates) {
    if (mapping[c.key] !== undefined || usedCols.has(c.col)) continue;
    mapping[c.key] = c.col;
    usedCols.add(c.col);
  }

  // Content sniffing for columns with blank / odd headers (e.g. Aadhaar in old sheets).
  const sniff = (key, test) => {
    if (mapping[key] !== undefined) return;
    const width = Math.max(headers.length, ...sampleRows.map((r) => r.length));
    for (let col = 0; col < width; col++) {
      if (usedCols.has(col)) continue;
      const vals = sampleRows.map((r) => r[col]).filter((v) => v !== null && v !== undefined && v !== "");
      if (vals.length < 3) continue;
      if (vals.filter(test).length / vals.length >= 0.7) {
        mapping[key] = col;
        usedCols.add(col);
        return;
      }
    }
  };
  sniff("aadhaarNo", (v) => cleanAadhaar(v).length === 12 && /^[\d\s-]+$/.test(cellText(v)));
  sniff("phone", (v) => isValidPhone(cleanPhone(v)));
  return mapping;
}

export function isRowEmpty(row, mapping) {
  const keys = ["displayName", "phone", "aadhaarNo", "fatherName"];
  return !keys.some((k) => mapping[k] !== undefined && cellText(row[mapping[k]]));
}

const agentKeyOf = (code, name) => {
  const c = cellText(code).toUpperCase().replace(/\s+/g, "");
  if (c) return `code:${c}`;
  const n = cleanName(name);
  return n ? `name:${n}` : "";
};

const normPerson = (s) =>
  cellText(s).toLowerCase().replace(/\s+/g, "").replace(/(जी|ji)$/i, "").replace(/[^\p{L}\p{N}]/gu, "");

/** Unique agent codes / names found in the sheet, with an automatic match against system agents. */
export function collectAgents(records, agentsList = []) {
  const map = new Map();
  for (const r of records) {
    const key = r.agentKey;
    if (!key) continue;
    if (!map.has(key)) map.set(key, { key, code: r.agentCodeRaw, names: new Set(), count: 0 });
    const e = map.get(key);
    e.count++;
    if (r.agentNameRaw) e.names.add(r.agentNameRaw);
  }
  const normCode = (s) => cellText(s).toUpperCase().replace(/\s+/g, "");
  return [...map.values()].map((e) => {
    const names = [...e.names];
    let match = null;
    if (e.code) {
      const c = normCode(e.code);
      match = agentsList.find((a) => c && (normCode(a.agentCode) === c || normCode(a.oldAgentId) === c));
    }
    if (!match) {
      for (const n of names) {
        const nn = normPerson(n);
        if (nn.length < 2) continue;
        match = agentsList.find((a) => normPerson(a.displayName) === nn);
        if (match) break;
      }
    }
    return { ...e, names, agentId: match?.id || null, autoMatched: !!match };
  });
}

/**
 * Convert raw sheet rows → normalized member records (program independent).
 * Each record: { rowNo, data:{...}, errors:[], warnings:[], agentKey, ... }
 */
export function buildRecords(rows, headerRowIdx, mapping, options = {}) {
  const { appNoFromOldNo = true, estimateDobFromAge = true } = options;
  const get = (row, key) => (mapping[key] === undefined ? undefined : row[mapping[key]]);
  const out = [];
  const seenAadhaar = new Map();

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    if (isRowEmpty(row, mapping)) continue;
    const errors = [];
    const warnings = [];

    const displayName = cleanName(get(row, "displayName"));
    if (!displayName) errors.push("नाम नहीं है");

    const dateJoin = parseDate(get(row, "dateJoin"));
    if (!dateJoin) errors.push(`सदस्यता तारीख गलत/खाली (${cellText(get(row, "dateJoin")) || "—"})`);

    let bobDate = parseDate(get(row, "bobDate"));
    if (!bobDate) {
      const age = parseAmount(get(row, "age"));
      if (estimateDobFromAge && age && age > 0 && age < 120 && dateJoin) {
        bobDate = `01-01-${Number(dateJoin.slice(6)) - Math.round(age)}`;
        warnings.push(`जन्म तारीख उम्र (${age}) से अनुमानित`);
      } else {
        errors.push(`जन्म तारीख गलत/खाली (${cellText(get(row, "bobDate")) || "—"})`);
      }
    }
    if (bobDate && dateJoin) {
      const age = decimalAge(bobDate, dateJoin);
      if (age === null || age < 0) errors.push("जन्म तारीख, सदस्यता तारीख के बाद है");
      else if (age > 110) errors.push(`उम्र ${Math.floor(age)} वर्ष — जन्म तारीख जाँचें`);
    }

    const phoneRaw = cellText(get(row, "phone"));
    let phone = cleanPhone(phoneRaw);
    if (!phone) warnings.push("मोबाइल नंबर खाली");
    else if (!isValidPhone(phone)) { warnings.push(`मोबाइल नंबर गलत (${phoneRaw})`); phone = phoneRaw; }
    let phoneAlt = cleanPhone(get(row, "phoneAlt"));
    if (phoneAlt && !isValidPhone(phoneAlt)) phoneAlt = "";

    const aadhaarNo = cleanAadhaar(get(row, "aadhaarNo"));
    if (!aadhaarNo) warnings.push("आधार नंबर खाली");
    else if (aadhaarNo.length !== 12) warnings.push(`आधार नंबर 12 अंक का नहीं (${aadhaarNo})`);
    if (aadhaarNo.length === 12) {
      if (seenAadhaar.has(aadhaarNo)) errors.push(`डुप्लिकेट आधार — Excel पंक्ति ${seenAadhaar.get(aadhaarNo)} में पहले से`);
      else seenAadhaar.set(aadhaarNo, i + 1);
    }

    const address = cellText(get(row, "currentAddress"));
    const village = cellText(get(row, "village"));
    const stateRaw = cellText(get(row, "state"));
    const state = detectState(stateRaw) || detectState(address) || stateRaw;
    const oldMemberNo = cellText(get(row, "oldMemberNo"));
    const gotra = cleanName(get(row, "gotra"));
    const jati = cleanName(get(row, "jati")) || gotra;
    const genderRaw = cellText(get(row, "gender")).toLowerCase();
    const gender = /^(m|male|पुरुष|लड़का)/.test(genderRaw) ? "male" : /^(f|female|महिला|स्त्री|लड़की)/.test(genderRaw) ? "female" : "";

    const agentCodeRaw = cellText(get(row, "agentCode")).replace(/\s+/g, " ").trim();
    const agentNameRaw = cleanName(get(row, "agentName"));

    out.push({
      rowNo: i + 1, // Excel row number (1-based)
      errors,
      warnings,
      agentKey: agentKeyOf(agentCodeRaw, agentNameRaw),
      agentCodeRaw,
      agentNameRaw,
      data: {
        displayName,
        fatherName: cleanName(get(row, "fatherName")),
        guardian: cleanName(get(row, "guardian")),
        guardianRelation: cleanName(get(row, "guardianRelation")),
        gotra,
        jati,
        gender,
        phone,
        phoneAlt,
        aadhaarNo,
        bobDate,
        dateJoin,
        currentAddress: address || [village, cellText(get(row, "city")), cellText(get(row, "district"))].filter(Boolean).join(", "),
        village: village || address,
        city: cellText(get(row, "city")),
        district: cellText(get(row, "district")),
        state,
        pinCode: cellText(get(row, "pinCode")).replace(/\D/g, ""),
        oldMemberNo,
        applicationNumber: cellText(get(row, "applicationNumber")) || (appNoFromOldNo ? oldMemberNo : ""),
        joinFees: parseAmount(get(row, "joinFees")),
        agentCommission: parseAmount(get(row, "agentCommission")),
        paidAmount: parseAmount(get(row, "paidAmount")),
        remainingAmount: parseAmount(get(row, "remainingAmount")),
        kistAmount: parseAmount(get(row, "kistAmount")),
      },
    });
  }
  return out;
}

/** Fee maths shared by preview + import. */
export function computeFees(data, ageGroupJoinFee, { commissionCountsAsPaid = true } = {}) {
  const total = data.joinFees > 0 ? data.joinFees : Number(ageGroupJoinFee) || 0;
  let paid = (data.paidAmount || 0) + (commissionCountsAsPaid ? data.agentCommission || 0 : 0);
  if (!data.paidAmount && !data.agentCommission && data.remainingAmount !== null && data.remainingAmount !== undefined && total) {
    paid = Math.max(0, total - data.remainingAmount);
  }
  paid = Math.max(0, Math.min(paid, total || paid));
  const remaining = Math.max(0, total - paid);
  return { total, paid, remaining, done: total > 0 && remaining === 0 };
}

/** Pick a program whose name looks like the file / sheet name (विवाह, मायरा, सुरक्षा …). */
const PROGRAM_HINTS = [
  ["विवाह", "vivah", "vivaah", "marriage", "marriege", "शादी"],
  ["मायरा", "मामेरा", "mayra", "mamera", "मायरो"],
  ["सुरक्षा", "suraksha", "surksha"],
];
export function guessProgramId(text, programList = []) {
  const t = cellText(text).toLowerCase();
  for (const hint of PROGRAM_HINTS) {
    if (!hint.some((h) => t.includes(h))) continue;
    const p = programList.find((pr) => hint.some((h) => String(pr.name || "").toLowerCase().includes(h)));
    if (p) return p.id;
  }
  return null;
}
