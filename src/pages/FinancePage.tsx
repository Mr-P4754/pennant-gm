import { Building2, Coins, ShieldAlert, Ticket, Users } from 'lucide-react';
import { getTeamPlayers } from '../engine/aiManager';
import { isInDeficitPenalty } from '../engine/finance';
import { formatMoney } from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';

export function FinancePage() {
  const { game, setTicketPrice } = useGameStore();
  const showToast = useUIStore((s) => s.showToast);

  if (!game) return null;

  const team = game.teams[game.userTeamId];
  const fin = team.finance;
  const roster = getTeamPlayers(team.id, game.players);
  const salaryTotal = roster.reduce((s, p) => s + p.salary, 0);
  const avgAttendance =
    fin.yearlyHomeGames > 0 ? Math.round(fin.yearlyAttendance / fin.yearlyHomeGames) : 0;
  const maxCap = team.stadiumCapacity + (team.facilities.stadium - 1) * 2500;
  const inDeficit = isInDeficitPenalty(team);

  const totalIncome =
    fin.yearlyIncome.tickets +
    fin.yearlyIncome.merchandise +
    fin.yearlyIncome.sponsors +
    fin.yearlyIncome.broadcasting;

  const estimatedAnnualExpense =
    salaryTotal +
    45000 +
    35000 +
    (team.facilities.training +
      team.facilities.medical +
      team.facilities.scouting +
      team.facilities.stadium) *
      6000;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-white">球団経営・フロントオフィス</h1>
        <p className="text-xs text-slate-400">
          {team.name} ・ 本拠地：{team.stadiumName}（最大収容 {maxCap.toLocaleString()}人）
        </p>
      </div>

      {inDeficit && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/15 p-4 text-xs text-red-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-black text-red-300">赤字経営状態（ペナルティ適用中）</p>
            <p className="mt-0.5">
              現在の設定：{game.config.bankruptcyMode === 'penalty' ? '継続モード（制限付きで継続可能）' : 'ハードモード（2年連続赤字または-10億円で破綻）'}
            </p>
          </div>
        </div>
      )}

      {/* KPI カード */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Coins className="h-3.5 w-3.5 text-emerald-400" />
            保有資金
          </div>
          <div
            className={`mt-1.5 text-lg font-black tabular-nums sm:text-xl ${
              fin.funds < 0 ? 'text-red-400' : 'text-emerald-300'
            }`}
          >
            {formatMoney(fin.funds)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Users className="h-3.5 w-3.5 text-sky-400" />
            ファン数 / 平均動員
          </div>
          <div className="mt-1.5 text-lg font-black tabular-nums text-white sm:text-xl">
            {fin.fanCount}万人
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            平均 {avgAttendance.toLocaleString()}人 / 試合
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-xs text-slate-400">選手年俸総額</div>
          <div className="mt-1.5 text-lg font-black tabular-nums text-amber-300 sm:text-xl">
            {formatMoney(salaryTotal)}
          </div>
          <div className="text-[11px] text-slate-400">支配下 {roster.length}名</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-xs text-slate-400">オーナー評価</div>
          <div className="mt-1.5 text-lg font-black tabular-nums text-white sm:text-xl">
            {fin.ownerSatisfaction} / 100
          </div>
          <div className="text-[11px] text-slate-400">今季目標：{fin.targetRank}位以内</div>
        </div>
      </div>

      {/* 収支内訳 & チケット単価調整 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="text-sm font-black text-white">{game.year}年 収支状況</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            ※チケット・グッズ収入はホーム試合ごとに計上、スポンサー・放映権・年俸・維持費は年度末に一括精算されます
          </p>

          <div className="mt-4 space-y-2 text-xs tabular-nums">
            <div className="flex justify-between border-b border-slate-800 pb-1.5">
              <span className="text-slate-300">チケット収入（累計）</span>
              <span className="font-bold text-emerald-300">
                +{formatMoney(fin.yearlyIncome.tickets)}
              </span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-1.5">
              <span className="text-slate-300">グッズ・飲食収入（累計）</span>
              <span className="font-bold text-emerald-300">
                +{formatMoney(fin.yearlyIncome.merchandise)}
              </span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-1.5">
              <span className="text-slate-300">
                スポンサー収入（ランク{fin.sponsorRank}・年末精算）
              </span>
              <span className="font-semibold text-slate-300">
                {fin.yearlyIncome.sponsors > 0
                  ? `+${formatMoney(fin.yearlyIncome.sponsors)}`
                  : `見込 +${formatMoney(fin.sponsorRank * 35000)}〜`}
              </span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-1.5">
              <span className="text-slate-300">放映権収入（年末精算）</span>
              <span className="font-semibold text-slate-300">
                {fin.yearlyIncome.broadcasting > 0
                  ? `+${formatMoney(fin.yearlyIncome.broadcasting)}`
                  : '見込 +5億〜8億円'}
              </span>
            </div>
            <div className="flex justify-between pt-1 text-sm font-black">
              <span className="text-white">確定収入小計</span>
              <span className="text-emerald-300">{formatMoney(totalIncome)}</span>
            </div>
          </div>

          <div className="mt-5 space-y-2 border-t border-slate-800 pt-4 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-400">年間支出見込（年俸＋スタッフ＋維持費）</span>
              <span className="font-bold text-red-300">
                -{formatMoney(estimatedAnnualExpense)}
              </span>
            </div>
          </div>
        </section>

        {/* チケット価格設定 & 設備状況 */}
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-black text-white">
                <Ticket className="h-4 w-4 text-amber-400" />
                平均チケット価格設定
              </h2>
              <span className="text-base font-black text-amber-300 tabular-nums">
                {fin.ticketPrice.toLocaleString()}円
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              高くすると客単価が上がりますが観客動員率が下がります（適正目安：3,500円前後）。
            </p>
            <input
              type="range"
              min={2500}
              max={6000}
              step={100}
              value={fin.ticketPrice}
              onChange={(e) => {
                setTicketPrice(Number(e.target.value));
              }}
              onMouseUp={() => showToast(`チケット価格を ${fin.ticketPrice.toLocaleString()}円に設定しました`)}
              onTouchEnd={() => showToast(`チケット価格を ${fin.ticketPrice.toLocaleString()}円に設定しました`)}
              className="mt-4 h-2 w-full cursor-pointer accent-emerald-500"
            />
            <div className="mt-1 flex justify-between text-[10px] text-slate-500 tabular-nums">
              <span>2,500円（集客重視）</span>
              <span>3,500円（標準）</span>
              <span>6,000円（単価重視）</span>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-black text-white">
                <Building2 className="h-4 w-4 text-sky-400" />
                球団設備レベル
              </h2>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                Phase 3で投資強化を解放予定
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
              {[
                { label: '練習施設', lv: team.facilities.training, desc: '選手成長効率' },
                { label: '医療設備', lv: team.facilities.medical, desc: '疲労回復・ケガ予防' },
                { label: 'スカウト網', lv: team.facilities.scouting, desc: 'ドラフト・助っ人精度' },
                { label: '球場設備', lv: team.facilities.stadium, desc: '収容・グッズ単価' },
              ].map((fac) => (
                <div
                  key={fac.label}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-200">{fac.label}</span>
                    <span className="font-black text-emerald-400">Lv.{fac.lv}</span>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-400">{fac.desc}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
