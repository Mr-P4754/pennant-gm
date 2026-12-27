import Dexie, { type Table } from 'dexie';
import type { GameState, SaveMeta } from '../types/game';
import type { GameBoxScore } from '../types/match';
import { computeLeagueStandings } from '../engine/standings';

interface SnapshotRow {
  saveId: string;
  state: GameState;
}

class PennantDatabase extends Dexie {
  saves!: Table<SaveMeta, string>;
  snapshots!: Table<SnapshotRow, string>;
  gameLogs!: Table<GameBoxScore, string>;

  constructor() {
    super('PennantGMDatabase');
    this.version(1).stores({
      saves: 'saveId, updatedAt',
      snapshots: 'saveId',
      gameLogs: 'id, saveId, [saveId+year], [saveId+gameId]',
    });
  }
}

export const db = new PennantDatabase();

/** GameState から軽量なセーブ一覧メタ情報を抽出 */
export function buildSaveMeta(state: GameState, slotName?: string): SaveMeta {
  const userTeam = state.teams[state.userTeamId];
  const standings = computeLeagueStandings(state, userTeam.leagueId);
  const myRow = standings.find((r) => r.teamId === state.userTeamId);

  return {
    saveId: state.saveId,
    slotName: slotName ?? `${userTeam.name} (${state.year}年)`,
    userTeamId: state.userTeamId,
    userTeamName: userTeam.name,
    userTeamColor: userTeam.primaryColor,
    year: state.year,
    phase: state.phase,
    gamesPerSeason: state.config.gamesPerSeason,
    userWins: myRow?.wins ?? 0,
    userLosses: myRow?.losses ?? 0,
    userFunds: userTeam.finance.funds,
    updatedAt: Date.now(),
  };
}

/** セーブデータと新規ボックススコアを IndexedDB へトランザクション保存 */
export async function saveGameToDB(
  state: GameState,
  newBoxScores: GameBoxScore[] = [],
): Promise<SaveMeta> {
  const meta = buildSaveMeta(state);
  await db.transaction('rw', db.saves, db.snapshots, db.gameLogs, async () => {
    await db.saves.put(meta);
    await db.snapshots.put({ saveId: state.saveId, state });
    if (newBoxScores.length > 0) {
      await db.gameLogs.bulkPut(newBoxScores);
    }
  });
  return meta;
}

/** 全セーブスロット一覧を新しい順で取得 */
export async function listSavesFromDB(): Promise<SaveMeta[]> {
  return db.saves.orderBy('updatedAt').reverse().toArray();
}

/** 指定 saveId の GameState を取得 */
export async function loadGameFromDB(saveId: string): Promise<GameState | null> {
  const row = await db.snapshots.get(saveId);
  return row?.state ?? null;
}

/** セーブデータと紐づく試合ログを削除 */
export async function deleteSaveFromDB(saveId: string): Promise<void> {
  await db.transaction('rw', db.saves, db.snapshots, db.gameLogs, async () => {
    await db.saves.delete(saveId);
    await db.snapshots.delete(saveId);
    await db.gameLogs.where('saveId').equals(saveId).delete();
  });
}

/** 指定試合の詳細ボックススコアを遅延ロード */
export async function loadBoxScoreFromDB(
  saveId: string,
  gameId: string,
): Promise<GameBoxScore | null> {
  const rec = await db.gameLogs.get(`${saveId}:${gameId}`);
  return rec ?? null;
}

/** JSON文字列としてバックアップをエクスポート */
export function exportSaveAsJson(state: GameState): string {
  return JSON.stringify(
    {
      app: 'PENNANT_GM',
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2,
  );
}

/** JSON文字列から GameState をインポート検証 */
export function parseSaveFromJson(rawJson: string): GameState {
  const parsed = JSON.parse(rawJson) as { app?: string; state?: GameState };
  if (parsed?.app !== 'PENNANT_GM' || !parsed.state?.saveId || !parsed.state?.teams) {
    throw new Error('PENNANT GM の有効なセーブファイルではありません。');
  }
  return parsed.state;
}
