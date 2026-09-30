import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { Readable } from "stream";
import admin from "../../admin";

export const runtime = "nodejs";

const MAX_BYTES = 15 * 1024 * 1024;
const pad = (n) => String(n).padStart(2, "0");

// Convert an ExcelJS cell value into a JSON-safe primitive.
function toPlain(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return null;
    return { $date: `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}` };
  }
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return toPlain(v.result); // formula
    if ("text" in v) return toPlain(v.text); // hyperlink
    if (v.error) return null; // #VALUE!, #REF!…
    return String(v);
  }
  if (typeof v === "string") return v.replace(/ /g, " ");
  return v;
}

function sheetToRows(ws) {
  const rows = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const arr = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      arr[colNumber - 1] = toPlain(cell.value);
    });
    for (let i = 0; i < arr.length; i++) if (arr[i] === undefined) arr[i] = null;
    rows[rowNumber - 1] = arr;
  });
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  // trim trailing blank rows
  let end = rows.length;
  while (end > 0 && !rows[end - 1].some((v) => v !== null && v !== "")) end--;
  return rows.slice(0, end);
}

export async function POST(req) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    await admin.auth().verifyIdToken(token);

    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ success: false, message: "No file uploaded" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ success: false, message: "File too large (max 15 MB)" }, { status: 400 });
    }
    const name = file.name || "upload.xlsx";
    const buffer = Buffer.from(await file.arrayBuffer());
    const wb = new ExcelJS.Workbook();

    if (/\.csv$/i.test(name)) {
      await wb.csv.read(Readable.from(buffer.toString("utf-8")));
    } else if (/\.xlsx$|\.xlsm$/i.test(name)) {
      await wb.xlsx.load(buffer);
    } else {
      return NextResponse.json(
        { success: false, message: "Only .xlsx or .csv files are supported. Open old .xls files in Excel and 'Save As' .xlsx." },
        { status: 400 }
      );
    }

    const sheets = [];
    wb.eachSheet((ws) => {
      const rows = sheetToRows(ws);
      if (rows.length) sheets.push({ name: ws.name, rows });
    });
    if (!sheets.length) {
      return NextResponse.json({ success: false, message: "The file has no data" }, { status: 400 });
    }
    return NextResponse.json({ success: true, fileName: name, sheets });
  } catch (error) {
    console.error("IMPORT PARSE ERROR:", error);
    const status = /auth|token/i.test(error.code || "") ? 401 : 500;
    return NextResponse.json({ success: false, message: error.message }, { status });
  }
}
