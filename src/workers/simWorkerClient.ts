import { advanceDays, advanceOneDay, type SimStepResult } from '../engine/seasonRunner';
import type { GameState } from '../types/game';
import type { SimWorkerRequest, SimWorkerResponse } from './simWorker';

let workerInstance: Worker | null = null;
let requestCounter = 1;
const pending = new Map<
  number,
  { resolve: (res: SimStepResult) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./simWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (e: MessageEvent<SimWorkerResponse>) => {
      const msg = e.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error));
      }
    };
    workerInstance.onerror = (err) => {
      for (const [, p] of pending) {
        p.reject(new Error(err.message || 'Worker error'));
      }
      pending.clear();
      workerInstance = null;
    };
  }
  return workerInstance;
}

/** Web Worker 上で高速シミュレーションを実行（非対応時はメインスレッドへフォールバック） */
export async function runSimulationInWorker(
  state: GameState,
  days: number | 'END_OF_REGULAR' | 'END_OF_SEASON',
): Promise<SimStepResult> {
  const worker = getWorker();
  if (!worker) {
    return days === 1 ? advanceOneDay(state) : advanceDays(state, days);
  }

  return new Promise<SimStepResult>((resolve, reject) => {
    const id = requestCounter++;
    pending.set(id, { resolve, reject });
    const req: SimWorkerRequest =
      days === 1
        ? { id, type: 'ADVANCE_ONE_DAY', state }
        : { id, type: 'ADVANCE_DAYS', state, days };
    worker.postMessage(req);
  });
}
