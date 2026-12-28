import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArrowLeftRight,
  Calendar,
  Coins,
  LogOut,
  Trophy,
  Users,
} from 'lucide-react';
import { formatMoney } from '../../engine/rank';
import { getCurrentDateLabel } from '../../engine/seasonRunner';
import { computeLeagueStandings } from '../../engine/standings';
import { useGameStore } from '../../store/useGameStore';
import { useUIStore } from '../../store/useUIStore';
import { TeamChip } from '../common/RankBadge';
import { BoxScoreModal } from '../match/BoxScoreModal';
import { PlayerDetailModal } from '../player/PlayerDetailModal';

const NAV_ITEMS = [
  { to: '/home', label: 'ホーム', icon: Calendar },
  { to: '/roster', label: '編成', icon: Users },
  { to: '/standings', label: '順位', icon: Trophy },
  { to: '/offseason', label: '補強', icon: ArrowLeftRight },
  { to: '/finance', label: '経営', icon: Coins },
  { to: '/archive', label: '記録', icon: Archive },
];

/**
 * マルチデバイス・レスポンシブ共通レイアウトシェル
 * - Mobile (<640px): 上部コンパクトヘッダー + 下部固定タブバー (Safe Area対応)
 * - Tablet (640-1023px): 左アイコンレール (72px)
 * - Desktop (>=1024px): 左固定サイドバー (256px)
 */
export function AppShell({ children }: { children: ReactNode }) {
  const game = useGameStore((s) => s.game);
  const closeCurrentGame = useGameStore((s) => s.closeCurrentGame);
  const error = useGameStore((s) => s.error);
  const toastMessage = useUIStore((s) => s.toastMessage);
  const navigate = useNavigate();
  const location = useLocation();
  // 主要操作画面は1画面（100dvh）固定にし、ページ全体スクロールとカード内スクロールの重複を防止
  const isViewportLocked =
    location.pathname === '/roster' ||
    location.pathname === '/offseason' ||
    location.pathname === '/standings' ||
    location.pathname === '/finance' ||
    location.pathname === '/archive';

  if (!game) return null;

  const userTeam = game.teams[game.userTeamId];
  const standings = computeLeagueStandings(game, userTeam.leagueId);
  const myRow = standings.find((r) => r.teamId === userTeam.id);
  const dateLabel = getCurrentDateLabel(game);

  const handleExit = () => {
    closeCurrentGame();
    navigate('/');
  };

  return (
    <div
      className={`flex bg-slate-950 text-slate-100 ${
        isViewportLocked ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      }`}
    >
      {/* Tablet アイコンレール (sm〜md) & Desktop サイドバー (lg〜) */}
      <aside className="hidden shrink-0 border-r border-slate-800/90 bg-slate-900/90 sm:flex sm:w-[76px] sm:flex-col lg:w-64">
        <div
          className="border-b border-slate-800 p-3 lg:p-4"
          style={{
            background: `linear-gradient(135deg, ${userTeam.primaryColor}30 0%, rgba(15,23,42,0.2) 85%)`,
          }}
        >
          <div className="flex items-center justify-center lg:justify-start">
            <TeamChip shortName={userTeam.shortName} color={userTeam.primaryColor} />
            <div className="ml-2.5 hidden min-w-0 lg:block">
              <div className="truncate text-sm font-black text-white">{userTeam.name}</div>
              <div className="text-[11px] text-slate-400">{dateLabel}</div>
            </div>
          </div>

          {/* Desktop ステータスミニカード */}
          <div className="mt-3 hidden grid-cols-2 gap-2 rounded-xl bg-slate-950/70 p-2.5 text-xs lg:grid">
            <div>
              <div className="text-[10px] text-slate-400">現在順位</div>
              <div className="font-black text-white tabular-nums">
                {myRow ? `${myRow.rank}位 (${myRow.wins}勝${myRow.losses}敗)` : '-'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">球団資金</div>
              <div
                className={`font-black tabular-nums ${
                  userTeam.finance.funds < 0 ? 'text-red-400' : 'text-emerald-300'
                }`}
              >
                {formatMoney(userTeam.finance.funds)}
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-2 lg:p-3">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              title={label}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center justify-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition lg:justify-start ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-white'
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="hidden lg:inline">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-800 p-2 lg:p-3">
          <button
            type="button"
            onClick={handleExit}
            title="タイトルへ戻る"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-slate-800 hover:text-white lg:justify-start"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">タイトルへ戻る</span>
          </button>
        </div>
      </aside>

      {/* メインエリア */}
      <div
        className={`flex min-w-0 flex-1 flex-col ${
          isViewportLocked ? 'min-h-0 overflow-hidden' : ''
        }`}
      >
        {/* Mobile & Tablet トップバー */}
        <header
          className={`${
            isViewportLocked ? 'shrink-0' : 'sticky top-0'
          } z-30 flex items-center justify-between gap-2 border-b border-slate-800/90 px-4 py-2 backdrop-blur pt-safe lg:hidden`}
          style={{
            background: `linear-gradient(90deg, ${userTeam.primaryColor}30 0%, rgba(15,23,42,0.94) 60%)`,
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <TeamChip shortName={userTeam.shortName} color={userTeam.primaryColor} />
            <div className="min-w-0">
              <div className="truncate text-xs font-black text-white">{userTeam.name}</div>
              <div className="text-[11px] text-slate-300 tabular-nums">
                {dateLabel} ・ {myRow ? `${myRow.rank}位 ${myRow.wins}勝${myRow.losses}敗` : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              className={`rounded-lg bg-slate-950/70 px-2 py-1 text-[11px] font-black tabular-nums ${
                userTeam.finance.funds < 0 ? 'text-red-400' : 'text-emerald-300'
              }`}
            >
              {formatMoney(userTeam.finance.funds)}
            </div>
            <button
              type="button"
              onClick={handleExit}
              aria-label="タイトルへ"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800/80 text-slate-300 sm:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* エラー／トースト通知 */}
        {error && (
          <div className="mx-auto mt-2 w-full max-w-7xl shrink-0 px-3 sm:mt-3 sm:px-4">
            <div className="rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-200">
              {error}
            </div>
          </div>
        )}
        {toastMessage && (
          <div className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full border border-emerald-400/40 bg-slate-900/95 px-4 py-2 text-xs font-bold text-emerald-300 shadow-xl">
            {toastMessage}
          </div>
        )}

        {/* ページコンテンツ */}
        <main
          className={
            isViewportLocked
              ? 'mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col overflow-hidden px-2 pt-1.5 pb-1 sm:px-5 sm:py-3'
              : 'mx-auto w-full max-w-[1440px] flex-1 px-2.5 py-2 pb-20 sm:px-6 sm:py-5 sm:pb-8'
          }
        >
          {children}
        </main>

        {/* Mobile 下部タブバー（ビューポート固定画面時は flex 最下部として配置し二重スクロールを防止） */}
        {isViewportLocked && (
          <nav className="z-40 grid shrink-0 grid-cols-6 border-t border-slate-800 bg-slate-950/95 backdrop-blur pb-safe sm:hidden">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex min-h-[50px] flex-col items-center justify-center gap-0.5 pt-1 text-[10px] font-bold transition ${
                    isActive ? 'text-emerald-400' : 'text-slate-400'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span className="truncate">{label}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>

      {/* Mobile 下部固定タブバー (<640px・通常ページ用) */}
      {!isViewportLocked && (
        <nav className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-6 border-t border-slate-800 bg-slate-950/95 backdrop-blur pb-safe sm:hidden">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex min-h-[52px] flex-col items-center justify-center gap-0.5 pt-1 text-[10px] font-bold transition ${
                  isActive ? 'text-emerald-400' : 'text-slate-400'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>
      )}

      {/* グローバル詳細モーダル */}
      <PlayerDetailModal />
      <BoxScoreModal />
    </div>
  );
}
