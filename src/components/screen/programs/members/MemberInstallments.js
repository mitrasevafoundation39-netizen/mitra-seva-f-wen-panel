'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Empty, Row, Skeleton, Statistic, Table, Tag, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { collection, getDocs, query, where } from 'firebase/firestore';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { db } from '@/lib/firebase';
import { getErrorMessage, withTimeout } from '@/lib/errorMessage';

dayjs.extend(customParseFormat);
const { Text } = Typography;

const toDay = (v) => {
  if (!v) return null;
  if (v?.toDate) return dayjs(v.toDate());
  if (typeof v === 'string' && /^\d{2}-\d{2}-\d{4}$/.test(v)) return dayjs(v, 'DD-MM-YYYY');
  const d = dayjs(v);
  return d.isValid() ? d : null;
};
const fmt = (v) => toDay(v)?.format('DD-MM-YYYY') || '-';
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// किस्त में जमा राशि — पूरा भुगतान, आंशिक भुगतान या बाकी
export const paidOf = (p) => {
  if (p.status === 'paid') return Number(p.paidAmount ?? p.payAmount ?? 0);
  if (p.status === 'partial') return Number(p.paidAmount || 0);
  return 0;
};

export function summariseInstallments(rows) {
  const s = { total: rows.length, paid: 0, partial: 0, pending: 0, totalAmount: 0, paidAmount: 0 };
  rows.forEach((p) => {
    const amt = Number(p.payAmount || 0);
    s.totalAmount += amt;
    s.paidAmount += paidOf(p);
    if (p.status === 'paid') s.paid++;
    else if (p.status === 'partial') s.partial++;
    else s.pending++;
  });
  s.pendingAmount = Math.max(0, s.totalAmount - s.paidAmount);
  return s;
}

/**
 * सदस्य की सभी किस्तें (payment_pending) — database से असली data।
 * केवल equality filters हैं, इसलिए कोई composite index नहीं चाहिए
 * (पहले orderBy की वजह से "index required" error आता था)। Sorting browser में।
 */
export function useMemberInstallments(uid, programId, memberId, enabled = true) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!uid || !programId || !memberId) return;
    setLoading(true);
    setError(null);
    try {
      const q = query(
        collection(db, `users/${uid}/programs/${programId}/payment_pending`),
        where('memberId', '==', memberId),
        where('delete_flag', '==', false)
      );
      const snap = await withTimeout(getDocs(q));
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      data.sort((a, b) => (toDay(a.closing_date)?.valueOf() || 0) - (toDay(b.closing_date)?.valueOf() || 0));
      setRows(data);
    } catch (e) {
      console.error('Installments fetch error:', e);
      setError(getErrorMessage(e, 'किस्तों की जानकारी लोड नहीं हो सकी।'));
    } finally {
      setLoading(false);
    }
  }, [uid, programId, memberId]);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  return { rows, loading, error, reload: load };
}

export function InstallmentSummaryCards({ summary, loading, narrow = false }) {
  if (loading) return <Skeleton active paragraph={{ rows: 1 }} />;
  const items = [
    { t: 'कुल किस्तें', v: summary.total },
    { t: 'जमा किस्तें', v: summary.paid, c: '#389e0d' },
    { t: 'आंशिक', v: summary.partial, c: '#d48806' },
    { t: 'बाकी किस्तें', v: summary.pending, c: '#cf1322' },
    { t: 'कुल राशि', v: money(summary.totalAmount) },
    { t: 'जमा राशि', v: money(summary.paidAmount), c: '#389e0d' },
    { t: 'बाकी राशि', v: money(summary.pendingAmount), c: '#cf1322' },
  ];
  return (
    <Row gutter={[8, 8]}>
      {items.map((i) => (
        <Col key={i.t} xs={12} sm={8} md={narrow ? 8 : 6} lg={narrow ? 8 : 3}>
          <Card size="small" styles={{ body: { padding: 10 } }}>
            <Statistic title={i.t} value={i.v} valueStyle={{ fontSize: 16, color: i.c }} />
          </Card>
        </Col>
      ))}
    </Row>
  );
}

const statusTag = (s) =>
  s === 'paid' ? <Tag color="green">जमा</Tag> : s === 'partial' ? <Tag color="orange">आंशिक</Tag> : <Tag color="red">बाकी</Tag>;

export default function MemberInstallments({ uid, programId, member, enabled = true, compact = false }) {
  const { rows, loading, error, reload } = useMemberInstallments(uid, programId, member?.id, enabled);
  const summary = useMemo(() => summariseInstallments(rows), [rows]);

  const columns = [
    { title: '#', key: 'i', width: 50, render: (_, __, i) => i + 1 },
    {
      title: 'Closing सदस्य', key: 'c',
      render: (_, r) => (
        <div className="text-xs">
          <div className="font-medium">{r.paymentFor || '-'}</div>
          <Text type="secondary">{r.closingRegNo || ''}</Text>
        </div>
      ),
    },
    { title: 'किस्त तारीख', key: 'd', width: 110, render: (_, r) => fmt(r.closing_date) },
    { title: 'राशि', dataIndex: 'payAmount', width: 90, align: 'right', render: money },
    { title: 'जमा राशि', key: 'pa', width: 90, align: 'right', render: (_, r) => money(paidOf(r)) },
    { title: 'Status', dataIndex: 'status', width: 80, render: statusTag,
      filters: [{ text: 'जमा', value: 'paid' }, { text: 'आंशिक', value: 'partial' }, { text: 'बाकी', value: 'pending' }],
      onFilter: (v, r) => (r.status || 'pending') === v },
    { title: 'जमा तारीख', key: 'pd', width: 110, render: (_, r) => (r.paymentDate ? fmt(r.paymentDate) : '-') },
    { title: 'माध्यम', dataIndex: 'paymentMethod', width: 80, render: (m) => (m ? (m === 'cash' ? 'Cash' : 'Online') : '-') },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-between items-center">
        <Text strong>किस्तों की जानकारी</Text>
        <Button size="small" icon={<ReloadOutlined />} onClick={reload} loading={loading}>Refresh</Button>
      </div>
      {error ? (
        <Alert type="error" showIcon message={error} action={<Button size="small" onClick={reload}>पुनः प्रयास</Button>} />
      ) : (
        <>
          <InstallmentSummaryCards summary={summary} loading={loading && !rows.length} narrow={compact} />
          {!compact && (
            <Table
              size="small"
              columns={columns}
              dataSource={rows}
              rowKey="id"
              loading={loading}
              pagination={{ pageSize: 10, showSizeChanger: false }}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <Empty description="इस सदस्य की कोई किस्त नहीं है" /> }}
            />
          )}
        </>
      )}
    </div>
  );
}
