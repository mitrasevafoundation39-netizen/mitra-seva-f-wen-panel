import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  FiGrid,
  FiUsers,
  FiUser,
  FiFileText,
  FiSettings,
  FiCreditCard,
  FiMessageCircle,
  FiDownload,
  FiMenu,
  FiMoreVertical,
} from 'react-icons/fi';
import { useAuth } from '@/lib/AuthProvider';

/* ── Brand logo: stacked layers (orange) ─────────────────────────────────── */
const BrandLogo = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M24 30.5 5 21l19-9.5L43 21 24 30.5Z" fill="#FDBA74" />
    <path d="M24 24.5 5 15 24 5.5 43 15 24 24.5Z" fill="#FB923C" />
    <path d="m5 27 19 9.5L43 27" stroke="#F97316" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="m5 33.5 19 9.5 19-9.5" stroke="#EA580C" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ── Decorative mandala + leaves (background only) ───────────────────────── */
const Mandala = () => (
  <svg className="sb-mandala" viewBox="0 0 200 200" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="0.8">
      {Array.from({ length: 16 }).map((_, i) => (
        <ellipse key={i} cx="100" cy="55" rx="14" ry="42" transform={`rotate(${i * 22.5} 100 100)`} />
      ))}
      <circle cx="100" cy="100" r="30" />
      <circle cx="100" cy="100" r="18" />
      <circle cx="100" cy="100" r="92" />
    </g>
  </svg>
);

const Leaves = () => (
  <svg className="sb-leaves" viewBox="0 0 290 120" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 120 C60 80 130 70 290 100 L290 120 Z" fill="rgba(20,83,45,0.55)" />
    <path d="M0 120 C80 95 170 92 290 112 L290 120 Z" fill="rgba(234,179,8,0.35)" />
    <g fill="rgba(34,197,94,0.35)">
      <path d="M40 110 C30 80 45 55 62 40 C66 62 60 90 40 110Z" />
      <path d="M22 112 C8 96 6 78 12 62 C26 74 30 94 22 112Z" />
      <path d="M250 100 C238 76 244 52 262 36 C270 58 266 82 250 100Z" />
      <path d="M268 104 C260 90 262 74 274 62 C282 76 280 92 268 104Z" />
    </g>
  </svg>
);

const SideBar = ({ collapsed, onClose, onToggle }) => {
  const pathname = usePathname();
  const { user } = useAuth();
  const [requestCount, setRequestCount] = useState(0);

  // Requests का badge — RequestSection (TopBar) से count आता है
  useEffect(() => {
    const onCount = (e) => setRequestCount(Number(e.detail) || 0);
    if (typeof window !== 'undefined') {
      setRequestCount(Number(window.__mssfRequestCount) || 0);
      window.addEventListener('mssf:requests-count', onCount);
    }
    return () => window.removeEventListener('mssf:requests-count', onCount);
  }, []);

  const sections = [
    {
      label: 'Main Menu',
      items: [
        { icon: FiGrid, label: 'Dashboard', link: '/', description: 'Overview & analytics' },
        { icon: FiUsers, label: 'Members', link: '/members', description: 'Manage members' },
        { icon: FiUser, label: 'Agents', link: '/agents', description: 'Agent management' },
        { icon: FiFileText, label: 'Yojna', link: '/yojna', description: 'Schemes & programs' },
        { icon: FiCreditCard, label: 'Closing Payments', link: '/closingPayments', description: 'Closing payments' },
        { icon: FiCreditCard, label: 'Payments', link: '/transactions', description: 'Payment history' },
        // { icon: FiMessageCircle, label: 'Requests', action: 'requests', description: 'New requests', badge: requestCount },
      ],
    },
    // {
    //   label: 'Reports',
    //   items: [
    //     { icon: FiDownload, label: 'Data Import', link: '/setting?tab=data-upload', description: 'Excel / CSV upload' },
    //   ],
    // },
    {
      label: 'System',
      items: [{ icon: FiSettings, label: 'Settings', link: '/setting', description: 'App configuration' }],
    },
  ];

  const isActive = (item) => {
    if (!item.link) return false;
    const path = item.link.split('?')[0];
    if (item.link.includes('?')) return false; // deep-link items never steal the active state
    if (path === '/') return pathname === '/';
    return pathname.startsWith(path);
  };

  const NavItem = ({ item }) => {
    const active = isActive(item);
    const Icon = item.icon;
    const inner = (
      <>
        <span className={`sb-icon ${active ? 'sb-icon-active' : ''}`}>
          <Icon size={18} />
        </span>
        {!collapsed && (
          <span className="sb-text">
            <span className="sb-label">{item.label}</span>
            <span className="sb-desc">{item.description}</span>
          </span>
        )}
        {!collapsed && item.badge > 0 && <span className="sb-badge">{item.badge > 99 ? '99+' : item.badge}</span>}
        {collapsed && item.badge > 0 && <span className="sb-badge-dot" />}
        {active && !collapsed && <span className="sb-dot" />}
      </>
    );
    const cls = `sb-item ${active ? 'sb-item-active' : ''} ${collapsed ? 'sb-item-collapsed' : ''}`;

    if (item.action === 'requests') {
      return (
        <li>
          <button
            type="button"
            className={cls}
            title={collapsed ? item.label : ''}
            onClick={() => {
              window.dispatchEvent(new Event('mssf:open-requests'));
              onClose?.();
            }}
          >
            {inner}
          </button>
        </li>
      );
    }
    return (
      <li>
        <Link href={item.link} onClick={onClose} className={cls} title={collapsed ? item.label : ''}>
          {inner}
        </Link>
      </li>
    );
  };

  const displayName = user?.username || user?.displayName || 'Admin';
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <>
      <style>{`
        .sb-root {
          position: relative;
          font-family: 'Outfit', sans-serif;
          background: linear-gradient(180deg, #0b2266 0%, #0a1d57 45%, #081a4d 100%);
          color: #fff;
          overflow: hidden;
        }
        .sb-mandala {
          position: absolute; right: -70px; top: 38%;
          width: 230px; height: 230px;
          color: rgba(255,255,255,0.05);
          pointer-events: none;
        }
        .sb-leaves {
          position: absolute; left: 0; right: 0; bottom: 72px;
          width: 100%; height: 110px;
          pointer-events: none; opacity: 0.8;
        }
        /* छोटी screen height पर पत्तियाँ menu के ऊपर न आएँ */
        @media (max-height: 940px) { .sb-leaves { display: none; } }
        .sb-head { position: relative; z-index: 1; }
        .sb-title { font-weight: 800; font-size: 19px; letter-spacing: 0.01em; line-height: 1.1; }
        .sb-sub { font-size: 13px; color: rgba(255,255,255,0.7); margin-top: 3px; }
        .sb-toggle {
          width: 38px; height: 38px; border-radius: 12px;
          display: flex; align-items: center; justify-content: center;
          background: rgba(255,255,255,0.1); color: #e2e8f0;
          border: 1px solid rgba(255,255,255,0.08);
          transition: background 0.15s; flex-shrink: 0;
        }
        .sb-toggle:hover { background: rgba(255,255,255,0.18); }

        .sb-nav { position: relative; z-index: 1; }
        .sb-nav::-webkit-scrollbar { width: 3px; }
        .sb-nav::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius: 99px; }
        .sb-section {
          font-size: 11px; font-weight: 600; letter-spacing: 0.1em;
          color: rgba(255,255,255,0.55); text-transform: uppercase;
          padding: 0 12px; margin: 14px 0 8px;
        }
        .sb-item {
          width: 100%; display: flex; align-items: center; gap: 12px;
          padding: 9px 12px; border-radius: 14px;
          color: #fff; text-align: left; position: relative;
          border: 1px solid transparent;
          transition: background 0.15s, border-color 0.15s;
        }
        .sb-item:hover { background: rgba(255,255,255,0.06); }
        .sb-item-collapsed { justify-content: center; padding: 9px 0; }
        .sb-item-active {
          background: linear-gradient(135deg, #2f6bff 0%, #1d4ed8 100%) !important;
          border-color: rgba(147,197,253,0.35);
          box-shadow: 0 6px 18px rgba(37,99,235,0.45);
        }
        .sb-icon {
          width: 40px; height: 40px; border-radius: 12px; flex-shrink: 0;
          display: flex; align-items: center; justify-content: center;
          background: rgba(255,255,255,0.08); color: #e2e8f0;
        }
        .sb-icon-active { background: rgba(255,255,255,0.2); color: #fff; }
        .sb-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
        .sb-label { font-size: 14px; font-weight: 600; line-height: 1.2; color: #fff; }
        .sb-desc { font-size: 12px; color: rgba(255,255,255,0.62); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sb-item-active .sb-desc { color: rgba(255,255,255,0.85); }
        .sb-dot { width: 7px; height: 7px; border-radius: 50%; background: #fff; flex-shrink: 0; }
        .sb-badge {
          min-width: 22px; height: 22px; padding: 0 6px; border-radius: 99px;
          background: #ef4444; color: #fff; font-size: 12px; font-weight: 700;
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .sb-badge-dot {
          position: absolute; top: 8px; right: 14px;
          width: 9px; height: 9px; border-radius: 50%; background: #ef4444;
        }
        .sb-foot {
          position: relative; z-index: 1;
          border-top: 1px solid rgba(255,255,255,0.1);
          background: rgba(6,18,58,0.55);
        }
        .sb-avatar {
          width: 44px; height: 44px; border-radius: 50%; flex-shrink: 0;
          border: 2px solid rgba(255,255,255,0.85);
          display: flex; align-items: center; justify-content: center;
          font-weight: 700; font-size: 17px; color: #fff;
          background: rgba(255,255,255,0.08);
        }
        .sb-more {
          width: 32px; height: 32px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          background: rgba(255,255,255,0.1); color: #fff; flex-shrink: 0;
        }
      `}</style>

      <aside className={`sb-root flex flex-col h-full transition-all duration-300 ${collapsed ? 'w-20' : 'w-72'}`}>
        <Mandala />
        {!collapsed && <Leaves />}

        {/* Logo */}
        <div className={`sb-head flex items-center px-4 pt-4 pb-3 flex-shrink-0 ${collapsed ? 'flex-col gap-2' : 'gap-3'}`}>
          <BrandLogo size={collapsed ? 34 : 44} />
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="sb-title">MSSSF ADMIN</p>
              <p className="sb-sub">Admin Panel</p>
            </div>
          )}
          {onToggle && (
            <button type="button" className="sb-toggle" onClick={onToggle} aria-label="Toggle sidebar">
              <FiMenu size={17} />
            </button>
          )}
        </div>

        {/* Nav */}
        <nav className="sb-nav flex-1 overflow-y-auto px-3 pb-4">
          {sections.map((sec) => (
            <div key={sec.label}>
              {!collapsed ? <p className="sb-section">{sec.label}</p> : <div className="h-3" />}
              <ul className="space-y-1.5">
                {sec.items.map((item) => (
                  <NavItem key={item.label} item={item} />
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* User footer */}
        <div className={`sb-foot px-4 py-4 flex-shrink-0 flex items-center gap-3 ${collapsed ? 'justify-center' : ''}`}>
          <div className="sb-avatar">{initials}</div>
          {!collapsed && (
            <>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{displayName}</p>
                <p className="text-xs truncate" style={{ color: 'rgba(255,255,255,0.65)' }}>{user?.email || ''}</p>
              </div>
              <span className="sb-more"><FiMoreVertical size={16} /></span>
            </>
          )}
        </div>
      </aside>
    </>
  );
};

export default SideBar;
