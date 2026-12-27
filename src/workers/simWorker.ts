import { advanceDays, advanceOneDay, type SimStepResult } from '../engine/seasonRunner';
import type { GameState } from '../types/game';

export type SimWorkerRequest =
  | { id: number; type: 'ADVANCE_ONE_DAY'; state: GameState }
  | {
      id: number;
      type: 'ADVANCE_DAYS';
      state: GameState;
      days: number | 'END_OF_REGULAR' | 'END_OF_SEASON';
    };

export type SimWorkerResponse =
  | { id: number; ok: true; result: SimStepResult }
  | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<SimWorkerRequest>) => {
  const msg = event.data;
  try {
    const result =
      msg.type === 'ADVANCE_ONE_DAY'
        ? advanceOneDay(msg.state)
        : advanceDays(msg.state, msg.days);
    const response: SimWorkerResponse = { id: msg.id, ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const response: SimWorkerResponse = {
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : 'シミュレーション中にエラーが発生しました',
    };
    self.postMessage(response);
  }
};
