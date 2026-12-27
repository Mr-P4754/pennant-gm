import { X } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore';
import { useUIStore } from '../../store/useUIStore';
import { PowerproAbilitySheet } from './PowerproAbilitySheet';

/** どの画面からでも選手名タップで開くパワプロ風能力詳細モーダル */
export function PlayerDetailModal() {
  const playerId = useUIStore((s) => s.selectedPlayerId);
  const closePlayerModal = useUIStore((s) => s.closePlayerModal);
  const game = useGameStore((s) => s.game);
  const togglePlayerRosterStatus = useGameStore((s) => s.togglePlayerRosterStatus);
  const setPlayerTrainingFocus = useGameStore((s) => s.setPlayerTrainingFocus);
  const convertPlayerPosition = useGameStore((s) => s.convertPlayerPosition);
  const showToast = useUIStore((s) => s.showToast);

  if (!playerId || !game) return null;
  const player = game.players[playerId];
  if (!player) return null;

  const team = player.teamId ? game.teams[player.teamId] : null;
  const isUserTeam = player.teamId === game.userTeamId;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={closePlayerModal}
    >
      <div
        className="relative max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-2xl pb-safe sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="閉じる"
          onClick={closePlayerModal}
          className="absolute right-2.5 top-2 z-20 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800/90 text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <PowerproAbilitySheet
          key={player.id}
          player={player}
          team={team}
          isUserTeam={isUserTeam}
          onToggleRoster={togglePlayerRosterStatus}
          onChangeTrainingFocus={setPlayerTrainingFocus}
          onConvertPosition={async (pid, target) => {
            const res = await convertPlayerPosition(pid, target);
            showToast(res.ok ? 'メインポジションをコンバートしました！' : (res.reason ?? 'コンバートできません'));
          }}
        />
      </div>
    </div>
  );
}
