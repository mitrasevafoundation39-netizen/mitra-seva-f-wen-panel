"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  App, Alert, Button, Card, Checkbox, Col, Collapse, Empty, InputNumber, Popconfirm,
  Progress, Row, Segmented, Select, Space, Statistic, Table, Tabs, Tag, Tooltip, Typography, Upload,
} from "antd";
import {
  CheckCircleOutlined, CloudUploadOutlined, DeleteOutlined, DownloadOutlined,
  FileExcelOutlined, InboxOutlined, ReloadOutlined, SafetyCertificateOutlined, UndoOutlined,
} from "@ant-design/icons";
import { useDispatch, useSelector } from "react-redux";
import { v4 as uuidv4 } from "uuid";
import { auth } from "@/lib/firebase";
import { setgetMemberDataChange } from "@/redux/slices/commonSlice";
import {
  IMPORT_FIELDS, autoMapColumns, buildRecords, cellText, collectAgents, detectHeaderRow, guessProgramId,
} from "@/lib/excelImport";

const { Title, Text } = Typography;
const CHUNK = 200;

const colLetter = (i) => {
  let s = "";
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

const money = (v) => `₹${Number(v || 0).toLocaleString("en-IN")}`;

async function authFetch(url, opts = {}) {
  const token = await auth.currentUser?.getIdToken();
  const headers = { ...(opts.headers || {}), Authorization: `Bearer ${token}` };
  const res = await fetch(url, { ...opts, headers });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok || data.success === false) throw new Error(data.message || data.error || `Request failed (${res.status})`);
  return data;
}

function downloadCsv(filename, rows) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = "﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const TEMPLATE_HEADERS = [
  "कर्मांक नंबर", "सदस्य नाम", "माता/ पिता का नाम", "गोत्र", "पता", "जन्म तारीख", "खाता खोलने की तारीख",
  "आधार नंबर", "वारिस नाम", "वारिस संबंध", "मोबाइल नंबर", "एजेंट कोड", "कार्यकर्ता नाम", "सदस्य फीस",
  "एजेंट कमीशन", "जमा फीस", "शेष फीस",
];

// ─────────────────────────────────────────────────────────────────────────────
// One uploaded file → one program
// ─────────────────────────────────────────────────────────────────────────────
function ImportFilePanel({ file, programList, agentsList, onImported }) {
  const { message } = App.useApp();
  const dispatch = useDispatch();

  const [sheetIdx, setSheetIdx] = useState(0);
  const sheet = file.sheets[sheetIdx];
  const rows = sheet.rows;

  const [headerRow, setHeaderRow] = useState(() => detectHeaderRow(rows));
  const [mapping, setMapping] = useState({});
  const [programId, setProgramId] = useState(
    () => guessProgramId(`${file.fileName} ${sheet.name} ${rows.slice(0, 3).flat().join(" ")}`, programList)
  );
  const [options, setOptions] = useState({
    commissionCountsAsPaid: true,
    appNoFromOldNo: true,
    estimateDobFromAge: true,
    skipNoAgeGroup: false,
    createAccounts: false,
  });
  const [agentAssign, setAgentAssign] = useState({});
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(null);
  const [filter, setFilter] = useState("all");

  // Re-detect header + mapping when the sheet or header row changes.
  useEffect(() => {
    setHeaderRow(detectHeaderRow(sheet.rows));
  }, [sheetIdx]); // eslint-disable-line react-hooks/exhaustive-deps

  const headers = rows[headerRow] || [];
  const width = Math.max(headers.length, ...rows.slice(headerRow + 1, headerRow + 50).map((r) => r.length), 0);

  useEffect(() => {
    setMapping(autoMapColumns(rows[headerRow] || [], rows.slice(headerRow + 1, headerRow + 80)));
  }, [rows, headerRow]);

  const records = useMemo(
    () => buildRecords(rows, headerRow, mapping, options),
    [rows, headerRow, mapping, options]
  );

  const agentRows = useMemo(() => collectAgents(records, agentsList), [records, agentsList]);
  useEffect(() => {
    setAgentAssign((prev) => {
      const next = {};
      agentRows.forEach((a) => { next[a.key] = a.key in prev ? prev[a.key] : a.agentId; });
      const same = Object.keys(next).length === Object.keys(prev).length && Object.keys(next).every((k) => prev[k] === next[k]);
      return same ? prev : next;
    });
  }, [agentRows]);

  // Any change invalidates the last check.
  useEffect(() => { setPreview(null); setDone(null); }, [records, agentAssign, programId, options]);

  const firstDataRow = useMemo(() => {
    for (let i = headerRow + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (r.filter((v) => v !== null && v !== "").length >= 3) return r;
    }
    return [];
  }, [rows, headerRow]);

  const columnOptions = useMemo(
    () => [
      { label: "— नहीं (skip) —", value: -1 },
      ...Array.from({ length: width }, (_, i) => ({
        value: i,
        label: `${colLetter(i)}: ${cellText(headers[i]) || "(खाली हेडर)"}${firstDataRow[i] != null ? ` — ${cellText(firstDataRow[i]).slice(0, 25)}` : ""}`,
      })),
    ],
    [width, headers, firstDataRow]
  );

  const program = programList.find((p) => p.id === programId);
  const missingRequired = IMPORT_FIELDS.filter((f) => f.required && mapping[f.key] === undefined);
  const localErrors = records.filter((r) => r.errors.length).length;

  const payloadRecords = (list) =>
    list.map((r) => ({
      rowNo: r.rowNo, data: r.data, errors: r.errors, warnings: r.warnings,
      agentKey: r.agentKey, agentCodeRaw: r.agentCodeRaw, agentNameRaw: r.agentNameRaw,
    }));

  const handleCheck = useCallback(async () => {
    if (!programId) { message.warning("पहले योजना (Program) चुनें"); return; }
    if (missingRequired.length) { message.warning(`ज़रूरी कॉलम चुनें: ${missingRequired.map((f) => f.label).join(", ")}`); return; }
    if (!records.length) { message.warning("इस शीट में कोई सदस्य नहीं मिला"); return; }
    setChecking(true);
    try {
      const data = await authFetch("/api/import-excel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ programId, records: payloadRecords(records), agentAssignments: agentAssign, options, dryRun: true }),
      });
      const byRow = new Map(records.map((r) => [r.rowNo, r]));
      setPreview(data.results.map((x) => ({ ...x, rec: byRow.get(x.rowNo) })));
    } catch (e) {
      message.error(e.message);
    }
    setChecking(false);
  }, [programId, missingRequired, records, agentAssign, options, message]);

  const handleImport = useCallback(async () => {
    const readyRows = new Set(preview.filter((p) => p.status === "ready").map((p) => p.rowNo));
    const toSend = records.filter((r) => readyRows.has(r.rowNo));
    if (!toSend.length) { message.warning("इम्पोर्ट के लिए कोई सही पंक्ति नहीं है"); return; }
    setImporting(true);
    setProgress(0);
    const batchId = uuidv4();
    const all = [];
    let imported = 0;
    try {
      for (let i = 0; i < toSend.length; i += CHUNK) {
        const chunk = toSend.slice(i, i + CHUNK);
        const data = await authFetch("/api/import-excel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            programId,
            records: payloadRecords(chunk),
            agentAssignments: agentAssign,
            options,
            batch: { id: batchId, fileName: file.fileName, sheetName: sheet.name },
          }),
        });
        imported += data.imported;
        all.push(...data.results);
        setProgress(Math.round(((i + chunk.length) / toSend.length) * 100));
      }
      message.success(`${imported} सदस्य "${program?.name}" में जोड़ दिए गए`);
    } catch (e) {
      message.error(`इम्पोर्ट बीच में रुका: ${e.message}. जितने जुड़ गए वे इतिहास में दिखेंगे (Revert कर सकते हैं)।`);
    }
    const skippedBefore = preview.filter((p) => p.status === "skip");
    setDone({ batchId, imported, results: [...all, ...skippedBefore] });
    setImporting(false);
    dispatch(setgetMemberDataChange(true));
    if (typeof window !== "undefined") window.dispatchEvent(new Event("memberDataUpdate"));
    onImported?.();
  }, [preview, records, programId, agentAssign, options, file.fileName, sheet.name, program, message, dispatch, onImported]);

  const counts = useMemo(() => {
    if (!preview) return null;
    const ready = preview.filter((p) => p.status === "ready");
    return {
      total: preview.length,
      ready: ready.length,
      skip: preview.filter((p) => p.status === "skip").length,
      warn: preview.filter((p) => p.warnings?.length).length,
      fees: ready.reduce((s, p) => s + (p.summary?.joinFees || 0), 0),
      paid: ready.reduce((s, p) => s + (p.summary?.paid || 0), 0),
    };
  }, [preview]);

  const tableData = useMemo(() => {
    const src = done ? done.results.map((r) => ({ ...r, rec: records.find((x) => x.rowNo === r.rowNo) })) : preview || [];
    if (filter === "ready") return src.filter((p) => p.status === "ready" || p.status === "imported");
    if (filter === "skip") return src.filter((p) => p.status === "skip");
    if (filter === "warn") return src.filter((p) => p.warnings?.length);
    return src;
  }, [preview, done, filter, records]);

  const exportReport = () => {
    const src = done ? done.results : preview || [];
    const byRow = new Map(records.map((r) => [r.rowNo, r]));
    downloadCsv(`import-report-${file.fileName.replace(/\.[^.]+$/, "")}.csv`, [
      ["Excel Row", "नाम", "पिता", "मोबाइल", "आधार", "Status", "Member No", "Reg No", "कारण / चेतावनी"],
      ...src
        .slice()
        .sort((a, b) => a.rowNo - b.rowNo)
        .map((p) => {
          const d = byRow.get(p.rowNo)?.data || {};
          return [p.rowNo, d.displayName, d.fatherName, d.phone, d.aadhaarNo, p.status, p.memberNumber || "", p.registrationNumber || "",
            [...(p.reasons || []), ...(p.warnings || [])].join("; ")];
        }),
    ]);
  };

  const statusTag = (s) =>
    s === "imported" ? <Tag color="green">जुड़ गया</Tag> : s === "ready" ? <Tag color="blue">तैयार</Tag> : <Tag color="red">छोड़ा</Tag>;

  const columns = [
    { title: "Row", dataIndex: "rowNo", width: 60, fixed: "left" },
    { title: "नाम", dataIndex: "name", width: 140, fixed: "left", render: (v, r) => v || r.rec?.data?.displayName },
    { title: "पिता", width: 120, render: (_, r) => r.rec?.data?.fatherName },
    { title: "जन्म", width: 100, render: (_, r) => r.rec?.data?.bobDate || <Text type="danger">—</Text> },
    { title: "सदस्यता", width: 100, render: (_, r) => r.rec?.data?.dateJoin || <Text type="danger">—</Text> },
    { title: "मोबाइल", width: 110, render: (_, r) => r.rec?.data?.phone },
    { title: "आयु समूह", width: 90, render: (_, r) => (r.summary ? `${r.summary.age} (${r.summary.ageGroup || "—"})` : "") },
    { title: "फीस / जमा / शेष", width: 170, render: (_, r) => (r.summary ? `${money(r.summary.joinFees)} / ${money(r.summary.paid)} / ${money(r.summary.remaining)}` : "") },
    { title: "एजेंट", width: 120, render: (_, r) => r.summary?.agent || <Text type="secondary">{r.rec?.agentNameRaw || "Admin"}</Text> },
    { title: "स्थिति", dataIndex: "status", width: 90, render: statusTag },
    {
      title: "कारण / चेतावनी", width: 280,
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          {(r.reasons || []).map((x) => <Text key={x} type="danger" style={{ fontSize: 12 }}>• {x}</Text>)}
          {(r.warnings || []).map((x) => <Text key={x} type="warning" style={{ fontSize: 12 }}>• {x}</Text>)}
          {r.memberNumber ? <Text type="success" style={{ fontSize: 12 }}>सदस्य नं. {r.memberNumber} · {r.registrationNumber}</Text> : null}
        </Space>
      ),
    },
  ];

  const agentOptions = agentsList.map((a) => ({
    value: a.id,
    label: `${a.agentCode ? a.agentCode + " – " : ""}${a.displayName || a.email || a.id}`,
  }));

  return (
    <Space direction="vertical" size="middle" className="w-full">
      <Row gutter={[12, 12]}>
        <Col xs={24} md={10}>
          <Text strong>योजना (Program) <Text type="danger">*</Text></Text>
          <Select className="w-full mt-1" size="large" placeholder="किस योजना में जोड़ना है?"
            value={programId || undefined} onChange={setProgramId}
            options={programList.map((p) => ({ value: p.id, label: p.name }))} />
          {program && !program.ageGroups?.length && (
            <Text type="warning" style={{ fontSize: 12 }}>इस योजना में आयु समूह नहीं बने हैं — फीस Excel से ली जाएगी।</Text>
          )}
        </Col>
        <Col xs={12} md={8}>
          <Text strong>शीट (Sheet)</Text>
          <Select className="w-full mt-1" size="large" value={sheetIdx} onChange={setSheetIdx}
            options={file.sheets.map((s, i) => ({ value: i, label: `${s.name} (${s.rows.length} rows)` }))} />
        </Col>
        <Col xs={12} md={6}>
          <Text strong>हेडर पंक्ति (Header row)</Text>
          <InputNumber className="w-full mt-1" size="large" min={1} max={rows.length}
            value={headerRow + 1} onChange={(v) => v && setHeaderRow(v - 1)} />
        </Col>
      </Row>

      <Alert type={localErrors ? "warning" : "info"} showIcon
        message={`${records.length} सदस्य पंक्तियाँ मिलीं${localErrors ? ` · ${localErrors} में गलती (ये छोड़ी जाएँगी)` : ""}`}
        description="खाली पंक्तियाँ (सिर्फ़ क्रमांक वाली) अपने-आप हटा दी गई हैं।" />

      <Collapse defaultActiveKey={missingRequired.length ? ["map"] : []} items={[
        {
          key: "map",
          label: (
            <Space>
              <span>कॉलम मिलान (Column mapping)</span>
              <Tag color={missingRequired.length ? "red" : "green"}>
                {Object.keys(mapping).length} मिलाए{missingRequired.length ? ` · ${missingRequired.length} ज़रूरी बाकी` : ""}
              </Tag>
            </Space>
          ),
          children: (
            <Row gutter={[12, 10]}>
              {IMPORT_FIELDS.map((f) => (
                <Col xs={24} md={12} key={f.key}>
                  <Text style={{ fontSize: 12 }}>{f.label}{f.required && <Text type="danger"> *</Text>}</Text>
                  <Select className="w-full" size="small" showSearch optionFilterProp="label"
                    status={f.required && mapping[f.key] === undefined ? "error" : undefined}
                    value={mapping[f.key] ?? -1} options={columnOptions}
                    onChange={(v) => setMapping((m) => {
                      const next = { ...m };
                      if (v === -1) delete next[f.key];
                      else {
                        Object.keys(next).forEach((k) => { if (next[k] === v) delete next[k]; });
                        next[f.key] = v;
                      }
                      return next;
                    })} />
                </Col>
              ))}
            </Row>
          ),
        },
        {
          key: "agents",
          label: (
            <Space>
              <span>एजेंट मिलान (Agent mapping)</span>
              <Tag>{agentRows.filter((a) => agentAssign[a.key]).length}/{agentRows.length} जुड़े</Tag>
            </Space>
          ),
          children: agentRows.length ? (
            <Table size="small" rowKey="key" pagination={false} dataSource={agentRows} scroll={{ x: 600 }}
              columns={[
                { title: "Excel एजेंट कोड", dataIndex: "code", width: 120, render: (v) => v || "—" },
                { title: "Excel कार्यकर्ता नाम", dataIndex: "names", render: (v) => v.join(", ") },
                { title: "सदस्य", dataIndex: "count", width: 70 },
                {
                  title: "सिस्टम एजेंट", width: 260,
                  render: (_, a) => (
                    <Select className="w-full" size="small" allowClear showSearch optionFilterProp="label"
                      placeholder="Admin (कोई एजेंट नहीं)" value={agentAssign[a.key] || undefined}
                      onChange={(v) => setAgentAssign((s) => ({ ...s, [a.key]: v || null }))} options={agentOptions} />
                  ),
                },
              ]} />
          ) : <Text type="secondary">इस शीट में एजेंट कॉलम नहीं है — सभी सदस्य Admin के नाम से जुड़ेंगे।</Text>,
        },
        {
          key: "opts",
          label: "विकल्प (Options)",
          children: (
            <Space direction="vertical">
              <Checkbox checked={options.commissionCountsAsPaid}
                onChange={(e) => setOptions((o) => ({ ...o, commissionCountsAsPaid: e.target.checked }))}>
                कुल भुगतान = जमा फीस + एजेंट कमीशन (उदा. 8800 + 2200 = 11000 पूरा भुगतान)
              </Checkbox>
              <Checkbox checked={options.appNoFromOldNo}
                onChange={(e) => setOptions((o) => ({ ...o, appNoFromOldNo: e.target.checked }))}>
                पुराना कर्मांक नंबर को आवेदन नंबर (Application No.) के रूप में रखें
              </Checkbox>
              <Checkbox checked={options.estimateDobFromAge}
                onChange={(e) => setOptions((o) => ({ ...o, estimateDobFromAge: e.target.checked }))}>
                जन्म तारीख न हो तो "उम्र" कॉलम से अनुमान लगाएँ
              </Checkbox>
              <Checkbox checked={options.skipNoAgeGroup}
                onChange={(e) => setOptions((o) => ({ ...o, skipNoAgeGroup: e.target.checked }))}>
                जिनकी उम्र योजना के किसी आयु समूह में नहीं आती उन्हें छोड़ दें
              </Checkbox>
              <Checkbox checked={options.createAccounts}
                onChange={(e) => setOptions((o) => ({ ...o, createAccounts: e.target.checked }))}>
                सदस्यों के लॉगिन अकाउंट भी बनाएँ (धीमा)
              </Checkbox>
            </Space>
          ),
        },
      ]} />

      <Space wrap>
        <Button icon={<SafetyCertificateOutlined />} size="large" onClick={handleCheck} loading={checking}
          disabled={importing || !!done}>
          1. जाँचें (Check)
        </Button>
        <Popconfirm
          title="इम्पोर्ट शुरू करें?"
          description={`${counts?.ready || 0} सदस्य "${program?.name || ""}" में जोड़े जाएँगे।`}
          onConfirm={handleImport} okText="हाँ, जोड़ें" cancelText="नहीं" disabled={!counts?.ready || importing || !!done}>
          <Button type="primary" size="large" icon={<CloudUploadOutlined />} loading={importing}
            disabled={!counts?.ready || !!done}>
            2. इम्पोर्ट करें ({counts?.ready || 0})
          </Button>
        </Popconfirm>
        {(preview || done) && (
          <Button icon={<DownloadOutlined />} onClick={exportReport}>रिपोर्ट (CSV)</Button>
        )}
      </Space>

      {importing && <Progress percent={progress} status="active" />}

      {done && (
        <Alert type="success" showIcon icon={<CheckCircleOutlined />}
          message={`${done.imported} सदस्य जोड़े गए`}
          description="गलती हो तो नीचे 'इम्पोर्ट इतिहास' से इस इम्पोर्ट को Revert कर सकते हैं।" />
      )}

      {counts && !done && (
        <Row gutter={[12, 12]}>
          <Col xs={12} md={4}><Card size="small"><Statistic title="कुल" value={counts.total} /></Card></Col>
          <Col xs={12} md={5}><Card size="small"><Statistic title="जुड़ेंगे" value={counts.ready} valueStyle={{ color: "#157A41" }} /></Card></Col>
          <Col xs={12} md={5}><Card size="small"><Statistic title="छोड़े जाएँगे" value={counts.skip} valueStyle={{ color: "#B3261E" }} /></Card></Col>
          <Col xs={12} md={5}><Card size="small"><Statistic title="कुल फीस" value={money(counts.fees)} /></Card></Col>
          <Col xs={24} md={5}><Card size="small"><Statistic title="जमा" value={money(counts.paid)} /></Card></Col>
        </Row>
      )}

      {(preview || done) && (
        <>
          <Segmented value={filter} onChange={setFilter} options={[
            { label: "सभी", value: "all" },
            { label: "तैयार / जुड़े", value: "ready" },
            { label: "चेतावनी", value: "warn" },
            { label: "छोड़े गए", value: "skip" },
          ]} />
          <Table size="small" rowKey="rowNo" dataSource={tableData} columns={columns}
            scroll={{ x: 1400 }} pagination={{ pageSize: 20, showSizeChanger: true }} />
        </>
      )}
    </Space>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Import history (with revert)
// ─────────────────────────────────────────────────────────────────────────────
function ImportHistory({ refreshKey }) {
  const { message } = App.useApp();
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(false);
  const [batches, setBatches] = useState([]);
  const [reverting, setReverting] = useState(null);

  const load = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    try {
      const data = await authFetch("/api/import-excel");
      setBatches(data.batches || []);
    } catch (e) {
      message.error(e.message);
    }
    setLoading(false);
  }, [message]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const revert = async (b) => {
    setReverting(b.id);
    try {
      const data = await authFetch("/api/import-excel", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: b.id }),
      });
      message.success(`${data.deletedCount} सदस्य हटाए गए`);
      dispatch(setgetMemberDataChange(true));
      load();
    } catch (e) {
      message.error(e.message);
    }
    setReverting(null);
  };

  return (
    <Card title="इम्पोर्ट इतिहास (Import history)" size="small"
      extra={<Button size="small" icon={<ReloadOutlined />} onClick={load} loading={loading} />}>
      <Table size="small" rowKey="id" loading={loading} dataSource={batches} pagination={{ pageSize: 10 }}
        scroll={{ x: 800 }} locale={{ emptyText: <Empty description="अभी तक कोई इम्पोर्ट नहीं" /> }}
        columns={[
          { title: "तारीख", dataIndex: "createdAt", width: 150, render: (v) => (v ? new Date(v).toLocaleString("en-IN") : "—") },
          { title: "फ़ाइल", dataIndex: "fileName", ellipsis: true, render: (v, b) => <Tooltip title={b.sheetName}><FileExcelOutlined /> {v}</Tooltip> },
          { title: "योजना", dataIndex: "programName", width: 160 },
          { title: "जुड़े", dataIndex: "imported", width: 70 },
          { title: "छोड़े", dataIndex: "skipped", width: 70 },
          { title: "सदस्य नं.", width: 110, render: (_, b) => (b.memberNumberFrom ? `${b.memberNumberFrom}–${b.memberNumberTo}` : "—") },
          {
            title: "", width: 110,
            render: (_, b) => b.status === "reverted" ? <Tag>Reverted</Tag> : (
              <Popconfirm title="यह इम्पोर्ट हटाएँ?"
                description={`इस इम्पोर्ट से जुड़े ${b.imported} सदस्य और उनके फीस रिकॉर्ड हमेशा के लिए हटेंगे।`}
                okText="हटाएँ" okButtonProps={{ danger: true }} cancelText="नहीं" onConfirm={() => revert(b)}>
                <Button danger size="small" icon={<UndoOutlined />} loading={reverting === b.id}>Revert</Button>
              </Popconfirm>
            ),
          },
        ]} />
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────
const ExcelImport = () => {
  const { message } = App.useApp();
  const programList = useSelector((s) => s.data.programList || []);
  const agentsList = useSelector((s) => s.data.agentsList || []);
  const [files, setFiles] = useState([]);
  const [activeKey, setActiveKey] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const parseFile = async (f) => {
    const fd = new FormData();
    fd.append("file", f);
    setParsing(true);
    try {
      const data = await authFetch("/api/import-excel/parse", { method: "POST", body: fd });
      const id = uuidv4();
      setFiles((list) => [...list, { id, fileName: data.fileName, sheets: data.sheets }]);
      setActiveKey(id);
    } catch (e) {
      message.error(`${f.name}: ${e.message}`);
    }
    setParsing(false);
    return false;
  };

  const removeFile = (id) => {
    setFiles((list) => {
      const next = list.filter((x) => x.id !== id);
      if (activeKey === id) setActiveKey(next[0]?.id || null);
      return next;
    });
  };

  return (
    <Space direction="vertical" size="large" className="w-full">
      <Card>
        <Space className="w-full justify-between" wrap>
          <div>
            <Title level={4} style={{ marginBottom: 4 }}>डेटा अपलोड (Excel Import)</Title>
            <Text type="secondary">
              हर योजना की अलग Excel फ़ाइल अपलोड करें → योजना चुनें → कॉलम व एजेंट मिलाएँ → जाँचें → इम्पोर्ट।
            </Text>
          </div>
          <Button icon={<DownloadOutlined />} onClick={() => downloadCsv("member-import-template.csv", [TEMPLATE_HEADERS])}>
            खाली टेम्पलेट
          </Button>
        </Space>

        <Upload.Dragger className="mt-4 block" multiple accept=".xlsx,.xlsm,.csv" showUploadList={false}
          beforeUpload={parseFile} disabled={parsing}>
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">{parsing ? "फ़ाइल पढ़ी जा रही है…" : "Excel फ़ाइल यहाँ खींचें या क्लिक करें"}</p>
          <p className="ant-upload-hint">.xlsx या .csv · एक साथ कई फ़ाइलें चुन सकते हैं (हर फ़ाइल अलग योजना में)</p>
        </Upload.Dragger>
      </Card>

      {files.length > 0 && (
        <Card styles={{ body: { paddingTop: 8 } }}>
          <Tabs activeKey={activeKey} onChange={setActiveKey}
            items={files.map((f) => ({
              key: f.id,
              label: (
                <Space size={4}>
                  <FileExcelOutlined />
                  <span style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", display: "inline-block", verticalAlign: "bottom" }}>
                    {f.fileName}
                  </span>
                  <DeleteOutlined onClick={(e) => { e.stopPropagation(); removeFile(f.id); }} style={{ color: "#999" }} />
                </Space>
              ),
              children: (
                <ImportFilePanel file={f} programList={programList} agentsList={agentsList}
                  onImported={() => setHistoryKey((k) => k + 1)} />
              ),
            }))} />
        </Card>
      )}

      <ImportHistory refreshKey={historyKey} />
    </Space>
  );
};

export default ExcelImport;
