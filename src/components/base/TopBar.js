"use client";
import React, { useEffect, useState } from 'react';
import { Modal, Select } from 'antd';
import { signOut } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { usePathname, useRouter } from 'next/navigation';
import { FiMenu, FiLogOut, FiChevronDown, FiSearch } from 'react-icons/fi';
import RequestSection from '../common/requestSection';
import { useAuth } from '@/lib/AuthProvider';
import { doc, onSnapshot, deleteDoc } from 'firebase/firestore';
import AddAgent from '../screen/agents/AddAgents';
import { useDispatch, useSelector } from 'react-redux';
import { setSelectedProgram } from '@/redux/slices/commonSlice';
import AddMember from '../screen/programs/members/AddMember';
import AddPaymentModal from '../common/addPayment/AddPaymentModal';

const { Option } = Select;

const TopBar = ({ toggleSidebar, showUserMenu, toggleUserMenu }) => {
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useDispatch();
  const { user } = useAuth();
  const programList = useSelector((state) => state.data.programList);
  const selectedProgram = useSelector((state) => state.data.selectedProgram);

  const logout = async () => {
    await signOut(auth);
    router.replace('/auth/login');
  };

  const handleLogout = async () => {
    try {
      const userId = user?.uid;
      const sessionToken = localStorage.getItem("session_token");
      if (userId && sessionToken) {
        await deleteDoc(doc(db, "users", userId, "sessions", sessionToken));
      }
      logout();
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  const handleProgramSelect = (programId) => {
    dispatch(setSelectedProgram(programList.find(p => p.id === programId)));
  };

  // सदस्य खोज — Members page पर तुरंत filter लगता है
  const submitSearch = (e) => {
    e?.preventDefault?.();
    const q = search.trim();
    if (pathname.startsWith('/members')) {
      window.dispatchEvent(new CustomEvent('mssf:member-search', { detail: q }));
    } else {
      router.push(q ? `/members?q=${encodeURIComponent(q)}` : '/members');
    }
  };

  useEffect(() => {
    const userId = user?.uid;
    const sessionToken = localStorage.getItem("session_token");
    if (!userId || !sessionToken) return;
    const sessionRef = doc(db, "users", userId, "sessions", sessionToken);
    const unsubscribe = onSnapshot(sessionRef, (snap) => {
      if (!snap.exists()) logout();
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const displayName = user?.username || user?.displayName || 'User';
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <>
      <style>{`
        .tb-root {
          font-family: 'Outfit', sans-serif;
          background: #fff;
          border-bottom: 1px solid #eef1f6;
          box-shadow: 0 1px 8px rgba(15,23,42,0.04);
          position: relative; z-index: 20;
        }
        .tb-burger {
          width: 40px; height: 40px; border-radius: 12px; flex-shrink: 0;
          display: none; align-items: center; justify-content: center;
          color: #334155; background: #f1f5f9;
        }
        @media (max-width: 768px) { .tb-burger { display: flex; } }

        .tb-search {
          display: flex; align-items: center; gap: 10px;
          height: 44px; padding: 0 14px;
          border: 1px solid #e6eaf1; border-radius: 12px;
          background: #fff; width: 100%; max-width: 320px;
          box-shadow: 0 1px 2px rgba(15,23,42,0.03);
          transition: border-color .15s, box-shadow .15s;
        }
        .tb-search:focus-within { border-color: #93c5fd; box-shadow: 0 0 0 3px rgba(59,130,246,0.12); }
        .tb-search input { border: 0; outline: 0; flex: 1; font-size: 13.5px; color: #0f172a; background: transparent; min-width: 0; }
        .tb-search input::placeholder { color: #94a3b8; }

        .tb-program .ant-select-selector {
          height: 44px !important; border-radius: 12px !important;
          border: 1px solid #e6eaf1 !important; background: #fff !important;
          display: flex !important; align-items: center !important;
          font-family: 'Outfit', sans-serif !important; font-weight: 600; font-size: 13.5px !important;
        }
        .tb-program.ant-select-focused .ant-select-selector { border-color: #93c5fd !important; box-shadow: 0 0 0 3px rgba(59,130,246,0.12) !important; }

        /* Colored action buttons (AddPayment / AddAgent / AddMember) */
        .tb-action-btn.ant-btn {
          height: 44px; padding: 0 18px; border-radius: 12px !important; border: 0 !important;
          font-family: 'Outfit', sans-serif; font-weight: 700; font-size: 13px; letter-spacing: 0.01em;
          color: #fff !important; box-shadow: 0 6px 14px -4px var(--tb-shadow);
          transition: transform .15s, box-shadow .15s, filter .15s;
        }
        .tb-action-btn.ant-btn:hover { transform: translateY(-1px); filter: brightness(1.05); }
        .tb-action-blue.ant-btn { background: linear-gradient(135deg,#3b82f6,#1d4ed8) !important; --tb-shadow: rgba(37,99,235,0.55); }
        .tb-action-orange.ant-btn { background: linear-gradient(135deg,#fb923c,#f97316) !important; --tb-shadow: rgba(249,115,22,0.55); }
        .tb-action-green.ant-btn { background: linear-gradient(135deg,#22c55e,#16a34a) !important; --tb-shadow: rgba(22,163,74,0.55); }

        .tb-icon-btn {
          width: 44px; height: 44px; border-radius: 12px;
          display: flex; align-items: center; justify-content: center;
          color: #1e293b; background: transparent; transition: background .15s;
        }
        .tb-icon-btn:hover { background: #f1f5f9; }

        .tb-user {
          display: flex; align-items: center; gap: 10px;
          padding: 4px 8px 4px 4px; border-radius: 40px; cursor: pointer;
          transition: background .15s;
        }
        .tb-user:hover { background: #f8fafc; }
        .tb-avatar {
          width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0;
          background: linear-gradient(135deg,#a855f7,#7c3aed);
          color: #fff; font-weight: 700; font-size: 16px;
          display: flex; align-items: center; justify-content: center;
        }
        .tb-user-name { font-size: 13.5px; font-weight: 700; color: #0f172a; white-space: nowrap; }

        .tb-dropdown {
          position: absolute; right: 0; top: calc(100% + 8px); width: 230px;
          background: #fff; border-radius: 14px; border: 1px solid #e2e8f0;
          box-shadow: 0 12px 28px rgba(15,23,42,0.12); overflow: hidden; z-index: 100;
          animation: tbDrop .18s ease;
        }
        .tb-dropdown-head { padding: 12px 16px; background: #f8fafc; border-bottom: 1px solid #f1f5f9; }
        .tb-logout {
          display: flex; align-items: center; gap: 10px; width: 100%;
          padding: 11px 16px; font-size: 13px; font-weight: 600; color: #ef4444;
        }
        .tb-logout:hover { background: #fef2f2; }
        @keyframes tbDrop { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }

        .tb-actions { display: flex; align-items: center; gap: 10px; }
        @media (max-width: 1180px) {
          .tb-user-name { display: none; }
        }
        @media (max-width: 1024px) {
          .tb-actions { order: 10; width: 100%; overflow-x: auto; padding-bottom: 2px; }
          .tb-search-wrap { max-width: 320px; }
          .tb-action-btn.ant-btn { height: 38px; padding: 0 14px; }
        }
        @media (max-width: 640px) {
          .tb-search-wrap { display: none; }
          .tb-program { width: 150px !important; }
        }
      `}</style>

      <header className="tb-root px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3">
        <button onClick={toggleSidebar} className="tb-burger" aria-label="Menu">
          <FiMenu size={20} />
        </button>

        {/* Search */}
        <form onSubmit={submitSearch} className="tb-search-wrap flex-1 min-w-[180px]">
          <label className="tb-search">
            <FiSearch size={17} className="text-slate-500 flex-shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search members, agents, schemes..."
              aria-label="Search"
            />
          </label>
        </form>

        <Select
          placeholder="योजना चुनें"
          className="tb-program ml-auto"
          style={{ width: 190 }}
          onChange={handleProgramSelect}
          value={selectedProgram ? selectedProgram.id : undefined}
          suffixIcon={<FiChevronDown size={15} className="text-slate-500" />}
        >
          {programList.map(p => (
            <Option key={p.id} value={p.id}>{p.name}</Option>
          ))}
        </Select>

        {/* Action buttons — एक ही instance (पहले mobile के लिए दूसरी copy भी बनती थी) */}
        <div className="tb-actions">
          <AddPaymentModal />
          <AddAgent />
          <AddMember />
        </div>

        <div className="tb-bell"><RequestSection /></div>

        {/* User menu */}
        <div className="relative user-menu-trigger tb-usermenu">
          <button onClick={toggleUserMenu} className="tb-user user-menu-trigger" type="button">
            <div className="tb-avatar">{initials}</div>
            <span className="tb-user-name">{displayName}</span>
            <FiChevronDown size={15} className="text-slate-500" />
          </button>
          {showUserMenu && (
            <div className="tb-dropdown user-menu-content">
              <div className="tb-dropdown-head">
                <p className="text-sm font-bold text-slate-800 truncate">{displayName}</p>
                <p className="text-xs text-slate-500 truncate mt-0.5">{user?.email || ''}</p>
              </div>
              <button onClick={() => setIsLogoutModalOpen(true)} className="tb-logout" type="button">
                <FiLogOut size={15} />
                <span>Logout</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <Modal
        title={
          <div className="flex items-center gap-2" style={{ color: '#ef4444' }}>
            <FiLogOut size={17} />
            <span style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700 }}>Confirm Logout</span>
          </div>
        }
        open={isLogoutModalOpen}
        onOk={handleLogout}
        onCancel={() => setIsLogoutModalOpen(false)}
        okText="Logout"
        cancelText="Cancel"
        centered
        maskClosable
        okButtonProps={{ danger: true }}
      >
        <p style={{ fontFamily: 'Outfit, sans-serif', color: '#475569', padding: '8px 0' }}>
          Are you sure you want to logout from the Trust Management System?
        </p>
      </Modal>
    </>
  );
};

export default TopBar;
