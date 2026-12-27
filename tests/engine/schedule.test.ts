import { describe, expect, it } from 'vitest';
import { TEAM_MASTERS } from '../../src/data/teams';
import { PRNG } from '../../src/engine/prng';
import { generateRegularSeasonSchedule } from '../../src/engine/schedule';

describe('日程生成エンジン (60試合 / 143試合)', () => {
  for (const gamesPerSeason of [60, 143] as const) {
    it(`${gamesPerSeason}試合モードで全12球団の試合数が一致し同日重複がない`, () => {
      const rng = new PRNG(123456);
      const schedule = generateRegularSeasonSchedule(2026, gamesPerSeason, rng);

      const expectedTotalGames = (12 * gamesPerSeason) / 2;
      expect(schedule.length).toBe(expectedTotalGames);

      const countByTeam = new Map<string, { total: number; home: number; away: number }>();
      for (const m of TEAM_MASTERS) {
        countByTeam.set(m.id, { total: 0, home: 0, away: 0 });
      }

      const dayTeamMap = new Map<number, Set<string>>();

      for (const g of schedule) {
        expect(g.homeTeamId).not.toBe(g.awayTeamId);
        const h = countByTeam.get(g.homeTeamId)!;
        const a = countByTeam.get(g.awayTeamId)!;
        h.total += 1;
        h.home += 1;
        a.total += 1;
        a.away += 1;

        if (!dayTeamMap.has(g.dateIndex)) {
          dayTeamMap.set(g.dateIndex, new Set());
        }
        const used = dayTeamMap.get(g.dateIndex)!;
        expect(used.has(g.homeTeamId)).toBe(false);
        expect(used.has(g.awayTeamId)).toBe(false);
        used.add(g.homeTeamId);
        used.add(g.awayTeamId);
      }

      for (const m of TEAM_MASTERS) {
        const rec = countByTeam.get(m.id)!;
        expect(rec.total).toBe(gamesPerSeason);
        // ホームとビジターの差は最大2試合以内
        expect(Math.abs(rec.home - rec.away)).toBeLessThanOrEqual(2);
      }
    });
  }
});
