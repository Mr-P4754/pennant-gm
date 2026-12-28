import type { ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PwaManager } from './components/common/PwaManager';
import { AppShell } from './components/layout/AppShell';
import { ArchivePage } from './pages/ArchivePage';
import { FinancePage } from './pages/FinancePage';
import { HomePage } from './pages/HomePage';
import { MatchPage } from './pages/MatchPage';
import { OffseasonPage } from './pages/OffseasonPage';
import { RosterPage } from './pages/RosterPage';
import { StandingsPage } from './pages/StandingsPage';
import { TitlePage } from './pages/TitlePage';
import { useGameStore } from './store/useGameStore';

/** ゲーム未ロード時はタイトル画面へリダイレクトするガード */
function RequireGame({ children }: { children: ReactNode }) {
  const game = useGameStore((s) => s.game);
  if (!game) {
    return <Navigate to="/" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <HashRouter>
      <PwaManager />
      <Routes>
        <Route path="/" element={<TitlePage />} />
        <Route
          path="/home"
          element={
            <RequireGame>
              <HomePage />
            </RequireGame>
          }
        />
        <Route
          path="/match"
          element={
            <RequireGame>
              <MatchPage />
            </RequireGame>
          }
        />
        <Route
          path="/roster"
          element={
            <RequireGame>
              <RosterPage />
            </RequireGame>
          }
        />
        <Route
          path="/standings"
          element={
            <RequireGame>
              <StandingsPage />
            </RequireGame>
          }
        />
        <Route
          path="/finance"
          element={
            <RequireGame>
              <FinancePage />
            </RequireGame>
          }
        />
        <Route
          path="/offseason"
          element={
            <RequireGame>
              <OffseasonPage />
            </RequireGame>
          }
        />
        <Route
          path="/archive"
          element={
            <RequireGame>
              <ArchivePage />
            </RequireGame>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}

export default App;
