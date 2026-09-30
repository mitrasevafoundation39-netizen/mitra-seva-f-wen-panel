"use client";
import { useAuth } from "@/lib/AuthProvider";
import { useSelector } from "react-redux";
import Link from "next/link";
import ClosingCom from "@/components/screen/home/ClosingCom";
import { useState, useEffect, useMemo } from "react";
import { App } from "antd";
import { collection, getDocs, limit, orderBy, query, where, getCountFromServer } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  FiUsers, FiCheckCircle, FiUser, FiChevronRight, FiZap, FiPieChart,
  FiClock, FiUserPlus, FiCreditCard, FiBarChart2, FiFileText,
} from "react-icons/fi";

/* ─── helpers ─────────────────────────────────────────────────────────────── */
const toDate = (v) => {
  if (!v) return null;
  if (v?.toDate) return v.toDate();
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
const timeAgo = (d) => {
  if (!d) return "";
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "अभी";
  if (s < 3600) return `${Math.floor(s / 60)} मिनट पहले`;
  if (s < 86400) return `${Math.floor(s / 3600)} घंटे पहले`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} दिन पहले`;
  return d.toLocaleDateString("en-IN");
};
const fire = (name) => window.dispatchEvent(new Event(name));

/* ─── Stat card ───────────────────────────────────────────────────────────── */
const THEMES = {
  blue:   { bg: "linear-gradient(135deg,#eaf1ff 0%,#f6f9ff 60%,#eef4ff 100%)", border: "#d7e4ff", tile: "linear-gradient(135deg,#3b82f6,#1d4ed8)", shadow: "rgba(37,99,235,.45)", accent: "#3b82f6", ghost: "#93b4f5" },
  green:  { bg: "linear-gradient(135deg,#e8f8ef 0%,#f5fcf8 60%,#ebf9f1 100%)", border: "#cdeedb", tile: "linear-gradient(135deg,#22c55e,#15803d)", shadow: "rgba(22,163,74,.45)", accent: "#22c55e", ghost: "#86d8a8" },
  orange: { bg: "linear-gradient(135deg,#fff1e6 0%,#fffaf5 60%,#fff3ea 100%)", border: "#fde1cb", tile: "linear-gradient(135deg,#fb923c,#ea580c)", shadow: "rgba(234,88,12,.45)", accent: "#f97316", ghost: "#f8b88b" },
};

const StatCard = ({ icon: Icon, ghost: Ghost, label, value, sub, theme, href, loading }) => {
  const t = THEMES[theme];
  return (
    <div className="dash-stat" style={{ background: t.bg, borderColor: t.border }}>
      <div className="dash-stat-tile" style={{ background: t.tile, boxShadow: `0 10px 20px -8px ${t.shadow}` }}>
        <Icon size={28} color="#fff" />
      </div>
      <div className="dash-stat-body">
        <p className="dash-stat-label">{label}</p>
        {loading ? <div className="dash-skel" style={{ width: 60, height: 34, margin: "6px 0" }} /> : <p className="dash-stat-value">{value}</p>}
        <p className="dash-stat-sub">{sub}</p>
      </div>
      <Ghost className="dash-stat-ghost" size={76} color={t.ghost} />
      <Link href={href} className="dash-stat-go" style={{ background: t.accent }} aria-label={label}>
        <FiChevronRight size={18} color="#fff" />
      </Link>
    </div>
  );
};

/* ─── Section card header ─────────────────────────────────────────────────── */
const CardHead = ({ icon: Icon, color, title, sub, right }) => (
  <div className="dash-card-head">
    <div className="dash-card-icon" style={{ color, background: `${color}14` }}><Icon size={20} /></div>
    <div className="flex-1 min-w-0">
      <p className="dash-card-title">{title}</p>
      <p className="dash-card-sub">{sub}</p>
    </div>
    {right}
  </div>
);

/* ─── Donut ───────────────────────────────────────────────────────────────── */
const Donut = ({ parts, centerValue, centerLabel }) => {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg width="124" height="124" viewBox="0 0 136 136" role="img" aria-label="Program overview chart">
      <circle cx="68" cy="68" r={r} fill="none" stroke="#eef2f7" strokeWidth="18" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * c;
        const el = (
          <circle key={p.label} cx="68" cy="68" r={r} fill="none" stroke={p.color} strokeWidth="18"
            strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset}
            transform="rotate(-90 68 68)" />
        );
        offset += len;
        return el;
      })}
      <text x="68" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="#0f172a">{centerValue}</text>
      <text x="68" y="86" textAnchor="middle" fontSize="11" fill="#64748b">{centerLabel}</text>
    </svg>
  );
};

/* ─── Home ────────────────────────────────────────────────────────────────── */
export default function Home() {
  const { user } = useAuth();
  const { message } = App.useApp();
  const selectedProgram = useSelector((state) => state.data.selectedProgram);
  const agentList = useSelector((state) => state.data.agentsList);

  const [closingCount, setClosingCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [activities, setActivities] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);

  /* असली गिनती सीधे database से (Firestore count aggregation) — program document
     के पुराने counters पर भरोसा नहीं, और कोई member document download नहीं होता। */
  const [counts, setCounts] = useState(null);
  const getClosingCount = async () => {
    if (!user || !selectedProgram) return;
    setIsLoading(true);
    setCounts(null);
    try {
      const col = collection(db, `users/${user.uid}/programs/${selectedProgram.id}/members`);
      const n = async (...conds) => (await getCountFromServer(query(col, ...conds))).data().count;
      const [total, active, blocked, closed] = await Promise.all([
        n(where('delete_flag', '==', false), where('status', 'in', ['accepted', 'blocked'])),
        n(where('delete_flag', '==', false), where('status', '==', 'accepted'), where('active_flag', '==', true)),
        n(where('delete_flag', '==', false), where('status', '==', 'blocked')),
        n(where('delete_flag', '==', false), where('active_flag', '==', true), where('marriage_flag', '==', true), where('status', 'in', ['closed', 'accepted'])),
      ]);
      setCounts({ total, active, blocked });
      setClosingCount(closed);
    } catch (e) {
      console.error('dashboard counts', e);
      setCounts(null); // fallback: program के counters
      message.error("डैशबोर्ड के आँकड़े लोड नहीं हो सके");
    } finally {
      setIsLoading(false);
    }
  };

  // हाल की गतिविधि — इस योजना के आख़िरी 5 भुगतान (सिर्फ़ 5 documents पढ़े जाते हैं)
  const getActivities = async () => {
    if (!user || !selectedProgram) return;
    setActivityLoading(true);
    try {
      const snap = await getDocs(query(
        collection(db, `users/${user.uid}/programs/${selectedProgram.id}/transactions`),
        orderBy("createdAt", "desc"),
        limit(5)
      ));
      setActivities(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => t.delete_flag !== true));
    } catch (e) {
      console.error("recent activity", e);
      setActivities([]);
    } finally {
      setActivityLoading(false);
    }
  };

  useEffect(() => {
    if (selectedProgram) {
      getClosingCount();
      getActivities();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProgram?.id, selectedProgram?.memberCount, selectedProgram?.inactivemembercount]); // सदस्य जुड़ने/block होने पर ताज़ा

  const activeMemberCount = counts ? counts.active : (selectedProgram?.memberCount || 0);
  const inactiveMemberCount = counts ? counts.blocked : (selectedProgram?.inactivemembercount || 0);
  const totalMembers = counts ? counts.total : activeMemberCount + inactiveMemberCount;
  const agentCount = (agentList || []).filter((a) => a.delete_flag !== true && a.status !== 'inactive').length;

  const overview = useMemo(() => {
    const parts = [
      { label: "Active Members", value: activeMemberCount, color: "#3b82f6" },
      { label: "Inactive Members", value: inactiveMemberCount, color: "#c7d2fe" },
      { label: "Closed Cases", value: closingCount, color: "#22c55e" },
      { label: "Total Agents", value: agentCount, color: "#f59e0b" },
    ];
    const sum = parts.reduce((s, p) => s + p.value, 0);
    const top = [...parts].sort((a, b) => b.value - a.value)[0];
    return { parts, sum, top };
  }, [activeMemberCount, inactiveMemberCount, closingCount, agentCount]);

  const quickActions = [
    { label: "Add Member", icon: FiUserPlus, color: "#2563eb", bg: "#eaf1ff", onClick: () => fire("mssf:open-add-member") },
    { label: "Add Agent", icon: FiUser, color: "#ea580c", bg: "#fff1e6", onClick: () => fire("mssf:open-add-agent") },
    { label: "Add Payment", icon: FiCreditCard, color: "#16a34a", bg: "#e8f8ef", onClick: () => fire("mssf:open-add-payment") },
    { label: "View Reports", icon: FiBarChart2, color: "#7c3aed", bg: "#f3ecff", href: "/transactions" },
  ];

  return (
    <>
      <style>{`
        .dash { font-family: 'Outfit', sans-serif; display: flex; flex-direction: column; gap: 20px; }

        /* Header + banner */
        .dash-hero { position: relative; min-height: 96px; display: flex; align-items: flex-start; margin-top: -8px; }
        .dash-hero-text { position: relative; z-index: 1; padding-top: 6px; max-width: 520px; }
        .dash-title { font-size: 32px; font-weight: 800; color: #0f172a; letter-spacing: -0.02em; display: flex; align-items: center; gap: 12px; line-height: 1.15; }
        .dash-subtitle { font-size: 15px; color: #64748b; margin-top: 8px; }
        .dash-banner {
          position: absolute; right: -24px; top: -58px; height: 150px; width: min(62%, 780px);
          background: url('/trust/dashboard-banner.png') right center / cover no-repeat;
          -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 22%);
                  mask-image: linear-gradient(90deg, transparent 0%, #000 22%);
          pointer-events: none;
        }
        @media (max-width: 1024px) { .dash-banner { display: none; } .dash-hero { min-height: 0; } }
        @media (max-width: 640px) { .dash-title { font-size: 26px; } }

        /* Stat cards */
        .dash-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; position: relative; z-index: 1; }
        @media (max-width: 1100px) { .dash-stats { grid-template-columns: repeat(2, 1fr); } }
        @media (max-width: 640px) { .dash-stats { grid-template-columns: 1fr; } }
        .dash-stat {
          position: relative; overflow: hidden; border: 1px solid; border-radius: 20px;
          padding: 24px 22px; display: flex; align-items: flex-start; gap: 20px; min-height: 120px;
          box-shadow: 0 10px 30px -18px rgba(15,23,42,.25);
          transition: transform .2s, box-shadow .2s;
        }
        .dash-stat:hover { transform: translateY(-2px); box-shadow: 0 16px 34px -18px rgba(15,23,42,.3); }
        .dash-stat-tile { width: 64px; height: 64px; border-radius: 18px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .dash-stat-body { position: relative; z-index: 1; min-width: 0; }
        .dash-stat-label { font-size: 13px; font-weight: 600; letter-spacing: .06em; color: #334155; text-transform: uppercase; }
        .dash-stat-value { font-size: 34px; font-weight: 800; color: #0f172a; line-height: 1.15; margin-top: 6px; }
        .dash-stat-sub { font-size: 13.5px; color: #64748b; margin-top: 4px; }
        .dash-stat-ghost { position: absolute; right: 70px; top: 50%; transform: translateY(-50%); opacity: .35; }
        .dash-stat-go {
          position: absolute; right: 22px; top: 50%; transform: translateY(-50%);
          width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
          box-shadow: 0 6px 14px -6px rgba(15,23,42,.5); transition: transform .15s;
        }
        .dash-stat-go:hover { transform: translateY(-50%) scale(1.08); }

        /* Cards */
        .dash-card { background: #fff; border: 1px solid #eef1f6; border-radius: 20px; box-shadow: 0 10px 30px -22px rgba(15,23,42,.3); }
        .dash-card-head { display: flex; align-items: center; gap: 12px; padding: 18px 20px 12px; }
        .dash-card-icon { width: 42px; height: 42px; border-radius: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .dash-card-title { font-size: 16.5px; font-weight: 700; color: #0f172a; }
        .dash-card-sub { font-size: 12.5px; color: #64748b; margin-top: 1px; }
        .dash-circle-btn { width: 32px; height: 32px; border-radius: 50%; border: 1px solid #e6eaf1; display: flex; align-items: center; justify-content: center; color: #2563eb; flex-shrink: 0; }
        .dash-circle-btn:hover { background: #f1f5ff; }
        .dash-bottom { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
        @media (max-width: 1100px) { .dash-bottom { grid-template-columns: 1fr 1fr; } }
        @media (max-width: 720px) { .dash-bottom { grid-template-columns: 1fr; } }

        .dash-qa { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; padding: 4px 20px 20px; }
        @media (max-width: 420px) { .dash-qa { grid-template-columns: repeat(2, 1fr); } }
        .dash-qa-item { display: flex; flex-direction: column; align-items: center; gap: 10px; font-size: 12.5px; font-weight: 600; color: #1e293b; text-align: center; white-space: nowrap; }
        .dash-qa-tile { width: 76px; height: 76px; max-width: 100%; border-radius: 16px; display: flex; align-items: center; justify-content: center; border: 1px solid #eef1f6; box-shadow: 0 8px 18px -12px rgba(15,23,42,.35); transition: transform .15s; }
        .dash-qa-item:hover .dash-qa-tile { transform: translateY(-2px); }

        .dash-ov { display: flex; align-items: center; gap: 12px; padding: 4px 20px 20px; flex-wrap: wrap; }
        .dash-ov-list { flex: 1; min-width: 190px; display: flex; flex-direction: column; gap: 12px; }
        .dash-ov-row { display: grid; grid-template-columns: 10px minmax(0,1fr) auto 46px; align-items: center; gap: 8px; font-size: 13px; color: #334155; }
        .dash-ov-row > span:nth-child(2) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dash-ov { justify-content: space-between; }
        .dash-ov-dot { width: 10px; height: 10px; border-radius: 3px; }
        .dash-ov-num { font-weight: 700; color: #0f172a; text-align: right; }
        .dash-ov-pct { font-size: 12px; color: #64748b; background: #f5f7fb; border-radius: 6px; padding: 2px 6px; text-align: center; }

        .dash-act { margin: 4px 20px 20px; border: 1px solid #eef1f6; border-radius: 14px; min-height: 146px; }
        .dash-act-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 26px 10px; color: #64748b; text-align: center; }
        .dash-act-row { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid #f3f5f9; }
        .dash-act-row:last-child { border-bottom: 0; }
        .dash-act-ic { width: 32px; height: 32px; border-radius: 10px; background: #e8f8ef; color: #16a34a; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .dash-view-all { font-size: 13px; font-weight: 600; color: #2563eb; border: 1px solid #dbe5ff; border-radius: 10px; padding: 6px 14px; }
        .dash-view-all:hover { background: #f1f5ff; }

        .dash-skel { background: linear-gradient(90deg,#eef2f7 25%,#e2e8f0 50%,#eef2f7 75%); background-size: 200% 100%; animation: dashShimmer 1.4s infinite; border-radius: 8px; }
        @keyframes dashShimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }

        /* Closed cases card wrapper */
        .dash-closing { overflow: hidden; }
      `}</style>

      <div className="dash">
        {/* Header */}
        <div className="dash-hero">
          <div className="dash-banner" aria-hidden="true" />
          <div className="dash-hero-text">
            <h1 className="dash-title">
              Dashboard
              <svg width="36" height="14" viewBox="0 0 36 14" aria-hidden="true"><path d="M2 8c5-6 9-6 14 0s9 6 18 0" stroke="#2563eb" strokeWidth="3" fill="none" strokeLinecap="round" /></svg>
            </h1>
            <p className="dash-subtitle">
              {selectedProgram
                ? <>View and manage your program data, members, agents and payments · <b style={{ color: '#1e293b' }}>{selectedProgram.name}</b></>
                : 'Select a program to see data'}
            </p>
          </div>
        </div>

        {/* Stat cards */}
        <div className="dash-stats">
          <StatCard icon={FiUsers} ghost={FiUsers} theme="blue" label="Total Members" value={totalMembers}
            sub={`${activeMemberCount} active · ${inactiveMemberCount} inactive`} href="/members" loading={isLoading && !counts} />
          <StatCard icon={FiCheckCircle} ghost={FiFileText} theme="green" label="Closing Members" value={closingCount}
            sub="Closed & accepted cases" href="/closingPayments" loading={isLoading} />
          <StatCard icon={FiUser} ghost={FiUsers} theme="orange" label="Total Agents" value={agentCount}
            sub="Active agents in system" href="/agents" />
        </div>

        {/* Closed cases */}
        <div className="dash-card dash-closing">
          <ClosingCom
            selectedProgram={selectedProgram}
            user={user}
            closingCount={closingCount}
            isLoading={isLoading}
            onRefresh={() => { getClosingCount(); setRefreshKey(k => k + 1); }}
            key={refreshKey}
          />
        </div>

        {/* Bottom row */}
        <div className="dash-bottom">
          {/* Quick actions */}
          <div className="dash-card">
            <CardHead icon={FiZap} color="#f59e0b" title="Quick Actions" sub="Perform common tasks quickly"
              right={<Link href="/members" className="dash-circle-btn" aria-label="Members"><FiChevronRight size={16} /></Link>} />
            <div className="dash-qa">
              {quickActions.map((a) => {
                const tile = (
                  <>
                    <span className="dash-qa-tile" style={{ background: a.bg, color: a.color }}><a.icon size={28} /></span>
                    <span>{a.label}</span>
                  </>
                );
                return a.href
                  ? <Link key={a.label} href={a.href} className="dash-qa-item">{tile}</Link>
                  : <button key={a.label} type="button" onClick={a.onClick} className="dash-qa-item">{tile}</button>;
              })}
            </div>
          </div>

          {/* Program overview */}
          <div className="dash-card">
            <CardHead icon={FiPieChart} color="#16a34a" title="Program Overview" sub="Current status summary"
              right={<Link href="/yojna" className="dash-circle-btn" aria-label="Yojna"><FiChevronRight size={16} /></Link>} />
            <div className="dash-ov">
              <div className="dash-ov-list">
                {overview.parts.map((p) => (
                  <div key={p.label} className="dash-ov-row">
                    <span className="dash-ov-dot" style={{ background: p.color }} />
                    <span>{p.label}</span>
                    <span className="dash-ov-num">{p.value}</span>
                    <span className="dash-ov-pct">{overview.sum ? Math.round((p.value / overview.sum) * 100) : 0}%</span>
                  </div>
                ))}
              </div>
              <Donut
                parts={overview.parts}
                centerValue={overview.top?.value || 0}
                centerLabel={(overview.top?.label || '').replace('Total ', '').replace(' Members', '')}
              />
            </div>
          </div>

          {/* Recent activities */}
          <div className="dash-card">
            <CardHead icon={FiClock} color="#2563eb" title="Recent Activities" sub="Latest actions in the system"
              right={<Link href="/transactions" className="dash-view-all">View All</Link>} />
            <div className="dash-act">
              {activityLoading ? (
                <div className="p-4 flex flex-col gap-3">
                  {[0, 1, 2].map((i) => <div key={i} className="dash-skel" style={{ height: 28 }} />)}
                </div>
              ) : activities.length === 0 ? (
                <div className="dash-act-empty">
                  <FiFileText size={34} style={{ opacity: 0.35, marginBottom: 10 }} />
                  <p style={{ fontWeight: 600, color: '#1e293b' }}>No recent activities</p>
                  <p style={{ fontSize: 12.5, marginTop: 2 }}>System activities will appear here.</p>
                </div>
              ) : (
                activities.map((t) => (
                  <div key={t.id} className="dash-act-row">
                    <span className="dash-act-ic"><FiCreditCard size={15} /></span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-slate-800 truncate">
                        {t.payerName || 'सदस्य'} — ₹{Number(t.amount || 0).toLocaleString('en-IN')}
                      </p>
                      <p className="text-[11.5px] text-slate-500 truncate">
                        {t.marriageMemberName ? `Closing: ${t.marriageMemberName}` : (t.transactionNumber || 'Payment')}
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">{timeAgo(toDate(t.createdAt))}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
