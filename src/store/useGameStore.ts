import { create } from 'zustand';
import {
  deleteSaveFromDB,
  exportSaveAsJson,
  listSavesFromDB,
  loadGameFromDB,
  parseSaveFromJson,
  saveGameToDB,
} from '../db/database';
import {
  assignPitcherRoleInTeam,
  autoManageTeamRoster,
  swapIchiNiGunInTeam,
  swapPitcherUsageInTeam,
  toggleRosterStatusInTeam,
  type PitcherUsageRole,
} from '../engine/aiManager';
import { createNewGameState } from '../engine/generator';
import { convertMainPosition } from '../engine/growth';
import { clamp } from '../engine/prng';
import { commitLiveUserMatch, startNextSeason } from '../engine/seasonRunner';
import type { GameConfig, GameState, SaveMeta } from '../types/game';
import type { GameBoxScore } from '../types/match';
import type {
  PitchCategory,
  TrainingFocus,
  TrainingTargetPosition,
} from '../types/player';
import { runSimulationInWorker } from '../workers/simWorkerClient';

interface GameStoreState {
  game: GameState | null;
  saves: SaveMeta[];
  isSimulating: boolean;
  isLoadingSaves: boolean;
  error: string | null;

  refreshSaves: () => Promise<void>;
  startNewGame: (config: GameConfig, userTeamId: string) => Promise<void>;
  loadSave: (saveId: string) => Promise<boolean>;
  deleteSave: (saveId: string) => Promise<void>;
  closeCurrentGame: () => void;

  /** 日程進行 */
  simulate: (days: number | 'END_OF_REGULAR' | 'END_OF_SEASON') => Promise<void>;
  /** ライブ観戦・采配した1試合を確定反映して1日進める */
  commitWatchedMatch: (box: GameBoxScore, postMatchSeed: number) => Promise<void>;
  /** 翌シーズン開始 */
  proceedToNextSeason: () => Promise<void>;

  /** 編成・育成・経営操作 */
  togglePlayerRosterStatus: (
    playerId: string,
  ) => Promise<{ ok: boolean; newStatus?: 'ICHI_GUN' | 'NI_GUN'; reason?: string }>;
  /** 1軍選手と2軍選手を直接入れ替える（31名満員時でも一発スワップ可能） */
  swapIchiNiGunPlayers: (
    ichiGunPlayerId: string,
    niGunPlayerId: string,
  ) => Promise<{ ok: boolean; reason?: string }>;
  setPlayerTrainingFocus: (
    playerId: string,
    focus: TrainingFocus,
    target?: { position?: TrainingTargetPosition; pitch?: PitchCategory },
  ) => Promise<void>;
  bulkSetTrainingFocus: (
    playerIds: string[],
    focus: TrainingFocus | 'AUTO_SMART',
    target?: { position?: TrainingTargetPosition; pitch?: PitchCategory },
  ) => Promise<number>;
  convertPlayerPosition: (
    playerId: string,
    target: TrainingTargetPosition,
  ) => Promise<{ ok: boolean; reason?: string }>;
  swapLineupOrder: (useDH: boolean, indexA: number, indexB: number) => Promise<void>;
  /** 打順を変えずに2選手間の守備位置のみを入れ替える */
  swapLineupPositions: (useDH: boolean, indexA: number, indexB: number) => Promise<void>;
  replaceLineupPlayer: (useDH: boolean, orderIndex: number, newPlayerId: string) => Promise<void>;
  swapRotationOrder: (indexA: number, indexB: number) => Promise<void>;
  /** 1軍投手2名の起用（先発・勝ち継投・中継ぎ・抑え）を入れ替える */
  swapPitcherUsage: (
    playerIdA: string,
    playerIdB: string,
  ) => Promise<{ ok: boolean; reason?: string }>;
  /** 1軍投手1名の起用役割を変更する */
  assignPitcherRole: (
    playerId: string,
    role: PitcherUsageRole,
  ) => Promise<{ ok: boolean; reason?: string }>;
  autoArrangeUserTeam: () => Promise<void>;
  setTicketPrice: (price: number) => Promise<void>;
  toggleAutoRosterForUser: () => Promise<void>;

  /** バックアップ JSON 入出力 */
  getBackupJson: () => string | null;
  importBackupJson: (raw: string) => Promise<void>;
}

/** 既存セーブデータに initialAbilities がない選手へ現在能力を補完する */
function ensureInitialAbilities(state: GameState): boolean {
  let patched = false;
  for (const p of Object.values(state.players)) {
    if (!p.initialAbilities) {
      p.initialAbilities = {
        recordedYear: state.year,
        batter: { ...p.batter },
        pitcher: p.pitcher
          ? {
              velocity: p.pitcher.velocity,
              control: p.pitcher.control,
              stamina: p.pitcher.stamina,
              pitches: p.pitcher.pitches.map((pt) => ({ ...pt })),
            }
          : undefined,
      };
      patched = true;
    }
  }
  return patched;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  game: null,
  saves: [],
  isSimulating: false,
  isLoadingSaves: false,
  error: null,

  refreshSaves: async () => {
    set({ isLoadingSaves: true });
    try {
      const saves = await listSavesFromDB();
      set({ saves, isLoadingSaves: false });
    } catch (e) {
      set({
        isLoadingSaves: false,
        error: e instanceof Error ? e.message : 'セーブ一覧の読込に失敗しました',
      });
    }
  },

  startNewGame: async (config, userTeamId) => {
    set({ isSimulating: true, error: null });
    try {
      const saveId = `save_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const state = createNewGameState(config, userTeamId, saveId);
      await saveGameToDB(state);
      const saves = await listSavesFromDB();
      set({ game: state, saves, isSimulating: false });
    } catch (e) {
      set({
        isSimulating: false,
        error: e instanceof Error ? e.message : '新規ゲーム作成に失敗しました',
      });
    }
  },

  loadSave: async (saveId) => {
    set({ isSimulating: true, error: null });
    try {
      const state = await loadGameFromDB(saveId);
      if (!state) {
        set({ isSimulating: false, error: 'セーブデータが見つかりません' });
        return false;
      }
      if (ensureInitialAbilities(state)) {
        await saveGameToDB(state);
      }
      set({ game: state, isSimulating: false });
      return true;
    } catch (e) {
      set({
        isSimulating: false,
        error: e instanceof Error ? e.message : 'セーブデータの読込に失敗しました',
      });
      return false;
    }
  },

  deleteSave: async (saveId) => {
    await deleteSaveFromDB(saveId);
    const saves = await listSavesFromDB();
    set((s) => ({
      saves,
      game: s.game?.saveId === saveId ? null : s.game,
    }));
  },

  closeCurrentGame: () => {
    set({ game: null });
  },

  simulate: async (days) => {
    const current = get().game;
    if (!current || get().isSimulating) return;
    set({ isSimulating: true, error: null });
    try {
      const { state, newBoxScores } = await runSimulationInWorker(current, days);
      await saveGameToDB(state, newBoxScores);
      const saves = await listSavesFromDB();
      set({ game: state, saves, isSimulating: false });
    } catch (e) {
      set({
        isSimulating: false,
        error: e instanceof Error ? e.message : '試合進行中にエラーが発生しました',
      });
    }
  },

  commitWatchedMatch: async (box, postMatchSeed) => {
    const current = get().game;
    if (!current) return;
    set({ isSimulating: true, error: null });
    try {
      const { state, newBoxScores } = commitLiveUserMatch(current, box, postMatchSeed);
      await saveGameToDB(state, newBoxScores);
      const saves = await listSavesFromDB();
      set({ game: state, saves, isSimulating: false });
    } catch (e) {
      set({
        isSimulating: false,
        error: e instanceof Error ? e.message : '試合結果の反映に失敗しました',
      });
    }
  },

  proceedToNextSeason: async () => {
    const current = get().game;
    if (!current || current.phase !== 'OFF_SEASON') return;
    set({ isSimulating: true });
    try {
      const nextState = startNextSeason(current);
      await saveGameToDB(nextState);
      const saves = await listSavesFromDB();
      set({ game: nextState, saves, isSimulating: false });
    } catch (e) {
      set({
        isSimulating: false,
        error: e instanceof Error ? e.message : '翌シーズンへの移行に失敗しました',
      });
    }
  },

  togglePlayerRosterStatus: async (playerId) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = toggleRosterStatusInTeam(next.teams[next.userTeamId], next.players, playerId);
    if (!res.ok) {
      set({ error: res.reason ?? '登録変更に失敗しました' });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  swapIchiNiGunPlayers: async (ichiGunPlayerId, niGunPlayerId) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = swapIchiNiGunInTeam(
      next.teams[next.userTeamId],
      next.players,
      ichiGunPlayerId,
      niGunPlayerId,
    );
    if (!res.ok) {
      set({ error: res.reason ?? '1・2軍入替に失敗しました' });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  setPlayerTrainingFocus: async (playerId, focus, target) => {
    const current = get().game;
    if (!current) return;
    const next = structuredClone(current);
    const player = next.players[playerId];
    if (!player || player.teamId !== next.userTeamId) return;
    player.trainingFocus = focus;
    if (focus === 'SUB_POSITION') {
      player.trainingTargetPosition =
        target?.position ?? player.trainingTargetPosition ?? 'OF';
    }
    if (focus === 'PITCH_LEARN') {
      player.trainingTargetPitch = target?.pitch ?? player.trainingTargetPitch ?? 'FORK';
    }
    await saveGameToDB(next);
    set({ game: next });
  },

  bulkSetTrainingFocus: async (playerIds, focus, target) => {
    const current = get().game;
    if (!current || playerIds.length === 0) return 0;
    const next = structuredClone(current);
    let updated = 0;

    const pitcherOnly: TrainingFocus[] = [
      'VELOCITY',
      'CONTROL',
      'STAMINA',
      'BREAKING',
      'PITCH_LEARN',
    ];
    const batterOnly: TrainingFocus[] = [
      'CONTACT',
      'POWER',
      'SPEED',
      'FIELDING',
      'SUB_POSITION',
    ];

    for (const pid of playerIds) {
      const p = next.players[pid];
      if (!p || p.teamId !== next.userTeamId || p.isRetired) continue;

      if (focus === 'AUTO_SMART') {
        if (p.primaryPosition === 'P' && p.pitcher) {
          if (p.pitcher.control < 60) p.trainingFocus = 'CONTROL';
          else if (p.pitcher.starterFit >= 70 && p.pitcher.stamina < 65) p.trainingFocus = 'STAMINA';
          else if (p.pitcher.velocity < 147) p.trainingFocus = 'VELOCITY';
          else p.trainingFocus = 'BREAKING';
        } else {
          if (p.batter.contact < 60) p.trainingFocus = 'CONTACT';
          else if (p.batter.power >= 65 && p.batter.power < 85) p.trainingFocus = 'POWER';
          else if (p.batter.speed >= 70 && p.batter.speed < 88) p.trainingFocus = 'SPEED';
          else p.trainingFocus = 'FIELDING';
        }
      } else {
        const isP = p.primaryPosition === 'P';
        if (isP && batterOnly.includes(focus)) continue;
        if (!isP && pitcherOnly.includes(focus)) continue;

        p.trainingFocus = focus;
        if (focus === 'SUB_POSITION') {
          p.trainingTargetPosition = target?.position ?? p.trainingTargetPosition ?? 'OF';
        }
        if (focus === 'PITCH_LEARN') {
          p.trainingTargetPitch = target?.pitch ?? p.trainingTargetPitch ?? 'FORK';
        }
      }
      updated += 1;
    }

    if (updated > 0) {
      await saveGameToDB(next);
      set({ game: next });
    }
    return updated;
  },

  convertPlayerPosition: async (playerId, target) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const player = next.players[playerId];
    if (!player || player.teamId !== next.userTeamId) {
      return { ok: false, reason: '自球団の選手ではありません' };
    }
    const res = convertMainPosition(player, target);
    if (!res.ok) return res;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return { ok: true };
  },

  swapLineupOrder: async (useDH, indexA, indexB) => {
    const current = get().game;
    if (!current || indexA === indexB) return;
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const lineup = useDH ? team.lineupDH : team.lineupNoDH;
    if (!lineup[indexA] || !lineup[indexB]) return;

    const tmp = lineup[indexA];
    lineup[indexA] = lineup[indexB];
    lineup[indexB] = tmp;
    lineup.forEach((slot, idx) => {
      slot.order = idx + 1;
    });

    await saveGameToDB(next);
    set({ game: next });
  },

  swapLineupPositions: async (useDH, indexA, indexB) => {
    const current = get().game;
    if (!current || indexA === indexB) return;
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const lineup = useDH ? team.lineupDH : team.lineupNoDH;
    if (!lineup[indexA] || !lineup[indexB]) return;
    if (lineup[indexA].position === 'P' || lineup[indexB].position === 'P') return;

    const tmpPos = lineup[indexA].position;
    lineup[indexA].position = lineup[indexB].position;
    lineup[indexB].position = tmpPos;

    await saveGameToDB(next);
    set({ game: next });
  },

  replaceLineupPlayer: async (useDH, orderIndex, newPlayerId) => {
    const current = get().game;
    if (!current) return;
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const lineup = useDH ? team.lineupDH : team.lineupNoDH;
    if (!lineup[orderIndex]) return;

    const existingIdx = lineup.findIndex((s) => s.playerId === newPlayerId);
    if (existingIdx >= 0) {
      const prevId = lineup[orderIndex].playerId;
      lineup[orderIndex].playerId = newPlayerId;
      lineup[existingIdx].playerId = prevId;
    } else {
      lineup[orderIndex].playerId = newPlayerId;
    }

    await saveGameToDB(next);
    set({ game: next });
  },

  swapRotationOrder: async (indexA, indexB) => {
    const current = get().game;
    if (!current || indexA === indexB) return;
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    if (!team.rotation[indexA] || !team.rotation[indexB]) return;
    const tmp = team.rotation[indexA];
    team.rotation[indexA] = team.rotation[indexB];
    team.rotation[indexB] = tmp;

    await saveGameToDB(next);
    set({ game: next });
  },

  swapPitcherUsage: async (playerIdA, playerIdB) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = swapPitcherUsageInTeam(
      next.teams[next.userTeamId],
      next.players,
      playerIdA,
      playerIdB,
    );
    if (!res.ok) {
      set({ error: res.reason ?? '投手起用の入替に失敗しました' });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  assignPitcherRole: async (playerId, role) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = assignPitcherRoleInTeam(
      next.teams[next.userTeamId],
      next.players,
      playerId,
      role,
    );
    if (!res.ok) {
      set({ error: res.reason ?? '役割変更に失敗しました' });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  autoArrangeUserTeam: async () => {
    const current = get().game;
    if (!current) return;
    const next = structuredClone(current);
    autoManageTeamRoster(next.teams[next.userTeamId], next.players);
    await saveGameToDB(next);
    set({ game: next, error: null });
  },

  setTicketPrice: async (price) => {
    const current = get().game;
    if (!current) return;
    const next = structuredClone(current);
    next.teams[next.userTeamId].finance.ticketPrice = clamp(
      Math.round(price / 100) * 100,
      2500,
      6000,
    );
    await saveGameToDB(next);
    set({ game: next });
  },

  toggleAutoRosterForUser: async () => {
    const current = get().game;
    if (!current) return;
    const next = structuredClone(current);
    next.config.autoRosterForUser = !next.config.autoRosterForUser;
    await saveGameToDB(next);
    set({ game: next });
  },

  getBackupJson: () => {
    const current = get().game;
    if (!current) return null;
    return exportSaveAsJson(current);
  },

  importBackupJson: async (raw) => {
    const imported = parseSaveFromJson(raw);
    ensureInitialAbilities(imported);
    await saveGameToDB(imported);
    const saves = await listSavesFromDB();
    set({ game: imported, saves, error: null });
  },
}));
