import { create } from 'zustand';
import {
  deleteSaveFromDB,
  exportSaveAsJson,
  listSavesFromDB,
  loadGameFromDB,
  parseSaveFromJson,
  saveGameToDB,
} from '../db/database';
import { autoManageTeamRoster } from '../engine/aiManager';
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
  togglePlayerRosterStatus: (playerId: string) => Promise<void>;
  setPlayerTrainingFocus: (
    playerId: string,
    focus: TrainingFocus,
    target?: { position?: TrainingTargetPosition; pitch?: PitchCategory },
  ) => Promise<void>;
  convertPlayerPosition: (
    playerId: string,
    target: TrainingTargetPosition,
  ) => Promise<{ ok: boolean; reason?: string }>;
  swapLineupOrder: (useDH: boolean, indexA: number, indexB: number) => Promise<void>;
  /** 打順を変えずに2選手間の守備位置のみを入れ替える */
  swapLineupPositions: (useDH: boolean, indexA: number, indexB: number) => Promise<void>;
  replaceLineupPlayer: (useDH: boolean, orderIndex: number, newPlayerId: string) => Promise<void>;
  swapRotationOrder: (indexA: number, indexB: number) => Promise<void>;
  autoArrangeUserTeam: () => Promise<void>;
  setTicketPrice: (price: number) => Promise<void>;
  toggleAutoRosterForUser: () => Promise<void>;

  /** バックアップ JSON 入出力 */
  getBackupJson: () => string | null;
  importBackupJson: (raw: string) => Promise<void>;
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
    if (!current) return;
    const next = structuredClone(current);
    const player = next.players[playerId];
    if (!player || player.teamId !== next.userTeamId) return;

    if (player.rosterStatus === 'NI_GUN') {
      if (player.injuryDays > 0) {
        set({
          error: `${player.name}は現在ケガ療養中（復帰まであと${player.injuryDays}日）のため1軍登録できません。`,
        });
        return;
      }
      const ichiCount = Object.values(next.players).filter(
        (p) => p.teamId === next.userTeamId && p.rosterStatus === 'ICHI_GUN' && !p.isRetired,
      ).length;
      if (ichiCount >= 31) {
        set({ error: '1軍登録枠（最大31名）がいっぱいです。先に選手を2軍へ降格させてください。' });
        return;
      }
      player.rosterStatus = 'ICHI_GUN';
    } else {
      player.rosterStatus = 'NI_GUN';
      // オーダーやローテから外す
      const team = next.teams[next.userTeamId];
      team.rotation = team.rotation.filter((id) => id !== playerId);
    }

    await saveGameToDB(next);
    set({ game: next, error: null });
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

  convertPlayerPosition: async (playerId, target) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const player = next.players[playerId];
    if (!player || player.teamId !== next.userTeamId) {
      return { ok: false, reason: '自球団の選手ではありません' };
    }
    const res = convertMainPosition(player, target);
    if (!res.ok) {
      return res;
    }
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
    // DHなしの投手枠とは守備位置交換不可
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

    // 既に別打順に入っている場合は入れ替え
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
    next.teams[next.userTeamId].finance.ticketPrice = clamp(Math.round(price / 100) * 100, 2500, 6000);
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
    await saveGameToDB(imported);
    const saves = await listSavesFromDB();
    set({ game: imported, saves, error: null });
  },
}));
