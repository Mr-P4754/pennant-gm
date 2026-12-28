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
import {
  convertMainPosition,
  dispatchPlayerToWinterLeague,
  ensureTeamCoaches,
  trainCoachAbroadInTeam,
  upgradeTeamFacility,
} from '../engine/growth';
import {
  advanceOffseasonStage,
  commitContractDecisions,
  ensureOffseasonState,
  executeTradeProposal,
  finishDraftConference,
  negotiateFaSigning,
  negotiatePlayerContract,
  refreshForeignCandidates,
  releaseUserPlayer,
  renewAllRemainingContracts,
  signForeignCandidate,
  signFreeAgentPlayer,
  submitUserDraftPick,
  type ContractBatchPlan,
} from '../engine/offseason';
import { retirePlayerAndOptionalCoach } from '../engine/records';
import { ensurePlayerTypeAndPotentials } from '../engine/potential';
import { clamp, PRNG } from '../engine/prng';
import { commitLiveUserMatch, startNextSeason } from '../engine/seasonRunner';
import type { GameConfig, GameState, OffseasonStage, SaveMeta } from '../types/game';
import type { GameBoxScore } from '../types/match';
import type {
  PitchCategory,
  TrainingFocus,
  TrainingTargetPosition,
} from '../types/player';
import type { Coach, CoachRole, FacilityLevels, WinterLeagueId } from '../types/team';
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
    target?: { position?: TrainingTargetPosition; pitch?: PitchCategory; abilityId?: string },
  ) => Promise<void>;
  bulkSetTrainingFocus: (
    playerIds: string[],
    focus: TrainingFocus | 'AUTO_SMART',
    target?: { position?: TrainingTargetPosition; pitch?: PitchCategory; abilityId?: string },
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
  /** 球団設備を1レベル強化する */
  upgradeFacility: (
    key: keyof FacilityLevels,
  ) => Promise<{ ok: boolean; reason?: string; newLevel?: number; cost?: number }>;
  /** コーチを交代・雇用する */
  hireCoach: (coach: Coach) => Promise<{ ok: boolean; reason?: string }>;
  /** コーチを海外留学研修へ送り育成力・分析力・指導特能を強化する */
  trainCoachAbroad: (
    coachId: string,
  ) => Promise<{ ok: boolean; reason?: string; summary?: string }>;
  /** 若手選手をウィンターリーグへ派遣する（年最大4名・7リーグ） */
  dispatchWinterLeague: (
    playerId: string,
    leagueId: WinterLeagueId,
  ) => Promise<{ ok: boolean; injured?: boolean; reason?: string; summary?: string }>;

  /** Phase 3: オフシーズン・補強アクション（不可逆ストーブリーグ日程進行・ドラフト・更改・FA・トレード・助っ人） */
  advanceStoveLeagueStage: () => Promise<{
    ok: boolean;
    nextStage?: OffseasonStage;
    message: string;
    preEntryEvents?: string[];
  }>;
  draftPick: (
    prospectId: string,
  ) => Promise<{ ok: boolean; wonLottery?: boolean; completed?: boolean; message: string }>;
  finishDraft: () => Promise<void>;
  negotiateContract: (
    playerId: string,
    offerSalary: number,
  ) => Promise<{ ok: boolean; agreed: boolean; message: string }>;
  releasePlayer: (playerId: string) => Promise<{ ok: boolean; message: string }>;
  renewAllContracts: () => Promise<number>;
  /** 契約更改の全体決定（更改・自由契約・監督/コーチ転身・首脳陣交代を一括確定） */
  commitAllContracts: (
    plans: ContractBatchPlan[],
    coachChanges?: Coach[],
  ) => Promise<{
    ok: boolean;
    renewedCount: number;
    releasedCount: number;
    convertedCount: number;
    coachChangedCount: number;
    holdoutIds: string[];
    message: string;
  }>;
  offerFaContract: (
    playerId: string,
    offerSalary: number,
  ) => Promise<{ ok: boolean; signed: boolean; message: string }>;
  acquireFreeAgent: (playerId: string) => Promise<{ ok: boolean; message: string }>;
  proposeTrade: (
    offerPlayerIds: string[],
    targetTeamId: string,
    targetPlayerId: string,
  ) => Promise<{ ok: boolean; accepted: boolean; message: string }>;
  acquireForeignPlayer: (candidateId: string) => Promise<{ ok: boolean; message: string }>;
  scoutNewForeignPlayers: () => Promise<{ ok: boolean; message: string }>;
  /** Phase 4: ベテラン選手の引退・殿堂入り審査・コーチ転身 */
  retirePlayer: (
    playerId: string,
    convertToCoachRole?: CoachRole,
  ) => Promise<{ ok: boolean; inducted?: boolean; message: string }>;

  /** バックアップ JSON 入出力 */
  getBackupJson: () => string | null;
  importBackupJson: (raw: string) => Promise<void>;
}

/** 既存セーブデータに initialAbilities やコーチ陣がない場合に自動補完する */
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
    if (ensurePlayerTypeAndPotentials(p, state.year)) {
      patched = true;
    }
  }
  for (const team of Object.values(state.teams)) {
    if (!team.coaches || team.coaches.length < 5) {
      ensureTeamCoaches(team, state.year);
      patched = true;
    }
    if (typeof team.winterLeagueUsedCount !== 'number') {
      team.winterLeagueUsedCount = 0;
      patched = true;
    }
  }
  if (!state.offseason || state.offseason.year !== state.year) {
    ensureOffseasonState(state);
    patched = true;
  }
  if (!Array.isArray(state.hallOfFame)) {
    state.hallOfFame = [];
    patched = true;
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
    if (focus === 'COACH_ABILITY') {
      player.trainingTargetAbilityId = target?.abilityId ?? player.trainingTargetAbilityId;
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
      } else if (
        focus === 'AUTO_WEAKNESS' ||
        focus === 'AUTO_STRENGTH' ||
        focus === 'AUTO_AVERAGE'
      ) {
        p.trainingFocus = focus;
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
        if (focus === 'COACH_ABILITY') {
          p.trainingTargetAbilityId = target?.abilityId ?? p.trainingTargetAbilityId;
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

  upgradeFacility: async (key) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const res = upgradeTeamFacility(team, key);
    if (!res.ok) {
      set({ error: res.reason ?? '設備投資に失敗しました' });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  hireCoach: async (coach) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const coaches = ensureTeamCoaches(team, next.year);
    const signingFee = Math.round(coach.salary * 0.5);
    if (team.finance.funds < signingFee) {
      const reason = `契約金が不足しています（必要額：${signingFee.toLocaleString()}万円）`;
      set({ error: reason });
      return { ok: false, reason };
    }
    team.finance.funds -= signingFee;
    team.finance.yearlyExpense.staff += signingFee;
    const idx = coaches.findIndex((c) => c.role === coach.role);
    const hired: Coach = { ...coach, yearsInTeam: 1 };
    if (idx >= 0) {
      coaches[idx] = hired;
    } else {
      coaches.push(hired);
    }
    team.coaches = coaches;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return { ok: true };
  },

  trainCoachAbroad: async (coachId) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const rng = new PRNG(next.seed);
    const res = trainCoachAbroadInTeam(team, coachId, rng);
    next.seed = rng.getSeed();
    if (!res.ok) {
      set({ error: res.reason ?? 'コーチ留学に失敗しました' });
      return res;
    }
    next.news.unshift({
      id: `coach_abroad_${Date.now()}`,
      year: next.year,
      dateLabel: `${next.year}年`,
      category: 'SYSTEM',
      title: res.summary ?? 'コーチ海外留学完了',
      detail: 'チーム全体の指導力が強化されました。',
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  dispatchWinterLeague: async (playerId, leagueId) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const team = next.teams[next.userTeamId];
    const player = next.players[playerId];
    if (!player || player.teamId !== team.id) {
      return { ok: false, reason: '自球団の選手ではありません' };
    }
    const rng = new PRNG(next.seed);
    const res = dispatchPlayerToWinterLeague(team, player, leagueId, next.year, rng);
    next.seed = rng.getSeed();
    if (!res.ok) {
      set({ error: res.reason ?? 'ウィンターリーグ派遣に失敗しました' });
      return res;
    }
    next.news.unshift({
      id: `wl_${Date.now()}_${playerId}`,
      year: next.year,
      dateLabel: `${next.year}年`,
      category: 'RECORD',
      title: res.summary ?? `${player.name}がウィンターリーグから帰国`,
      detail: res.injured
        ? 'ケガにより育成効果は得られませんでした。回復を待ちましょう。'
        : '海外での実戦経験により大きく成長を遂げました！',
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  advanceStoveLeagueStage: async () => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = advanceOffseasonStage(next);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  draftPick: async (prospectId) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = submitUserDraftPick(next, prospectId);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    next.news.unshift({
      id: `draft_${Date.now()}`,
      year: next.year,
      dateLabel: 'ドラフト会議',
      category: 'SYSTEM',
      title: res.message,
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  finishDraft: async () => {
    const current = get().game;
    if (!current) return;
    const next = structuredClone(current);
    finishDraftConference(next);
    await saveGameToDB(next);
    set({ game: next, error: null });
  },

  negotiateContract: async (playerId, offerSalary) => {
    const current = get().game;
    if (!current) return { ok: false, agreed: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = negotiatePlayerContract(next, playerId, offerSalary);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  releasePlayer: async (playerId) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = releaseUserPlayer(next, playerId);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    next.news.unshift({
      id: `release_${Date.now()}`,
      year: next.year,
      dateLabel: '契約更改',
      category: 'SYSTEM',
      title: res.message,
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  renewAllContracts: async () => {
    const current = get().game;
    if (!current) return 0;
    const next = structuredClone(current);
    const count = renewAllRemainingContracts(next);
    await saveGameToDB(next);
    set({ game: next, error: null });
    return count;
  },

  commitAllContracts: async (plans, coachChanges = []) => {
    const current = get().game;
    if (!current) {
      return {
        ok: false,
        renewedCount: 0,
        releasedCount: 0,
        convertedCount: 0,
        coachChangedCount: 0,
        holdoutIds: [],
        message: 'ゲームが読み込まれていません',
      };
    }
    const next = structuredClone(current);
    const res = commitContractDecisions(next, plans, coachChanges);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    next.news.unshift({
      id: `contracts_commit_${Date.now()}`,
      year: next.year,
      dateLabel: '契約更改',
      category: 'SYSTEM',
      title: res.message,
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  offerFaContract: async (playerId, offerSalary) => {
    const current = get().game;
    if (!current) return { ok: false, signed: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = negotiateFaSigning(next, playerId, offerSalary);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    next.news.unshift({
      id: `fa_${Date.now()}`,
      year: next.year,
      dateLabel: 'FA交渉',
      category: 'SYSTEM',
      title: res.message,
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  acquireFreeAgent: async (playerId) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = signFreeAgentPlayer(next, playerId);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    next.news.unshift({
      id: `free_${Date.now()}`,
      year: next.year,
      dateLabel: '自由契約',
      category: 'SYSTEM',
      title: res.message,
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  proposeTrade: async (offerPlayerIds, targetTeamId, targetPlayerId) => {
    const current = get().game;
    if (!current) return { ok: false, accepted: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = executeTradeProposal(next, offerPlayerIds, targetTeamId, targetPlayerId);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    if (res.accepted) {
      next.news.unshift({
        id: `trade_${Date.now()}`,
        year: next.year,
        dateLabel: next.phase === 'OFF_SEASON' ? 'オフ補強' : `${next.year}年`,
        category: 'SYSTEM',
        title: res.message,
      });
      if (next.news.length > 80) next.news.length = 80;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  acquireForeignPlayer: async (candidateId) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = signForeignCandidate(next, candidateId);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    next.news.unshift({
      id: `foreign_${Date.now()}`,
      year: next.year,
      dateLabel: next.phase === 'OFF_SEASON' ? 'オフ補強' : `${next.year}年`,
      category: 'SYSTEM',
      title: res.message,
    });
    if (next.news.length > 80) next.news.length = 80;
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  scoutNewForeignPlayers: async () => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = refreshForeignCandidates(next);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
  },

  retirePlayer: async (playerId, convertToCoachRole) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'ゲームが読み込まれていません' };
    const next = structuredClone(current);
    const res = retirePlayerAndOptionalCoach(next, playerId, convertToCoachRole);
    if (!res.ok) {
      set({ error: res.message });
      return res;
    }
    await saveGameToDB(next);
    set({ game: next, error: null });
    return res;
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
