import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Settings, Tv, PencilLine, TvMinimalPlay, Server, RefreshCw, AlertTriangle, Activity } from 'lucide-react';
import { api, formatDate } from './api';
import type { GenStatus } from '../shared/types';
import SettingsPage from './pages/SettingsPage';
import ChannelsPage from './pages/ChannelsPage';
import EditPage from './pages/EditPage';
import ChangesPage from './pages/ChangesPage';

function Layout({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<GenStatus | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const s = await api.getStatus();
        if (!cancelled) {
          setStatus(s);
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-badge">
              <TvMinimalPlay size={18} />
            </span>
            <span>
              <span className="brand-title">IPTV</span>
              Manager
            </span>
          </div>
          <nav>
            <NavLink to="/settings" className={({ isActive }) => (isActive ? 'active' : '')}>
              <Settings /> Beállítások
            </NavLink>
            <NavLink to="/channels" className={({ isActive }) => (isActive ? 'active' : '')}>
              <Tv /> Csatornák
            </NavLink>
            <NavLink to="/edit" className={({ isActive }) => (isActive ? 'active' : '')}>
              <PencilLine /> Szerkesztés
            </NavLink>
            <NavLink to="/changes" className={({ isActive }) => (isActive ? 'active' : '')}>
              <Activity /> Változások
            </NavLink>
          </nav>
        </div>
      </header>

      <main className="content">{children}</main>

      <footer className="statusbar">
        {error ? (
          <span className="badge badge-error">Szerver nem elérhető</span>
        ) : (
          <>
            <span className="row">
              <Server size={14} />
              Szerver: <strong>{status?.serverIp ?? '…'}:{status?.port ?? '…'}</strong>
            </span>
            <span className="row">
              <RefreshCw size={14} />
              M3U utolsó: <strong>{formatDate(status?.lastM3USuccess)}</strong>
            </span>
            <span className="row">
              <RefreshCw size={14} />
              EPG utolsó: <strong>{formatDate(status?.lastEPGSuccess)}</strong>
            </span>
            {status?.lastError && (
              <span className="badge badge-warn" title={status.lastError}>
                <span className="row">
                  <AlertTriangle size={13} />
                  {status.lastError}
                </span>
              </span>
            )}
          </>
        )}
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to="/settings" replace />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/channels" element={<ChannelsPage />} />
        <Route path="/edit" element={<EditPage />} />
        <Route path="/changes" element={<ChangesPage />} />
        <Route path="*" element={<Navigate to="/settings" replace />} />
      </Routes>
    </Layout>
  );
}
