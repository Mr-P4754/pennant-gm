interface DiamondViewProps {
  inning: number;
  half: 'TOP' | 'BOTTOM';
  outs: number;
  bases: [
    { playerId: string; name: string } | null,
    { playerId: string; name: string } | null,
    { playerId: string; name: string } | null,
  ];
  offenseTeamName: string;
  offenseColor: string;
  finished: boolean;
}

/** 走者状況・アウトカウント・イニングを可視化するSVGミニ球場 */
export function DiamondView({
  inning,
  half,
  outs,
  bases,
  offenseTeamName,
  offenseColor,
  finished,
}: DiamondViewProps) {
  const [b1, b2, b3] = bases;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-emerald-950/70 via-slate-950 to-slate-950 p-4">
      {/* 上部バー：イニング＆攻撃中チーム＆アウトランプ */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-black text-emerald-300 ring-1 ring-emerald-500/30">
            {finished ? '試合終了' : `${inning}回${half === 'TOP' ? '表' : '裏'}`}
          </span>
          {!finished && (
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: offenseColor }}
              />
              {offenseTeamName} 攻撃中
            </span>
          )}
        </div>

        {/* アウトカウントランプ */}
        <div className="flex items-center gap-1.5 rounded-lg bg-slate-900/90 px-2.5 py-1 text-xs font-black">
          <span className="text-slate-400">OUT</span>
          {[0, 1].map((idx) => (
            <span
              key={idx}
              className={`h-3 w-3 rounded-full border transition ${
                outs > idx
                  ? 'border-red-400 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]'
                  : 'border-slate-700 bg-slate-800'
              }`}
            />
          ))}
        </div>
      </div>

      {/* SVG ダイヤモンド */}
      <div className="relative mx-auto mt-2 w-full max-w-[300px]">
        <svg viewBox="0 0 260 210" className="h-auto w-full select-none">
          {/* 外野芝の扇形 */}
          <path
            d="M130,185 L22,82 A145,145 0 0,1 238,82 Z"
            fill="#065f46"
            fillOpacity="0.42"
            stroke="#10b981"
            strokeOpacity="0.35"
            strokeWidth="2"
          />
          {/* 内野ダイヤモンド */}
          <polygon
            points="130,54 200,124 130,184 60,124"
            fill="#78350f"
            fillOpacity="0.32"
            stroke="#d97706"
            strokeOpacity="0.45"
            strokeWidth="2"
          />
          {/* 内野芝 */}
          <polygon
            points="130,72 182,124 130,168 78,124"
            fill="#047857"
            fillOpacity="0.45"
          />
          {/* ピッチャーマウンド */}
          <circle cx="130" cy="124" r="9" fill="#b45309" fillOpacity="0.65" />
          <rect x="126" y="123" width="8" height="2" fill="#f8fafc" />

          {/* 2塁ベース */}
          <rect
            x="122"
            y="46"
            width="16"
            height="16"
            rx="2"
            transform="rotate(45 130 54)"
            fill={b2 ? '#fbbf24' : '#334155'}
            stroke={b2 ? '#fef08a' : '#94a3b8'}
            strokeWidth="2"
          />
          {/* 1塁ベース */}
          <rect
            x="192"
            y="116"
            width="16"
            height="16"
            rx="2"
            transform="rotate(45 200 124)"
            fill={b1 ? '#fbbf24' : '#334155'}
            stroke={b1 ? '#fef08a' : '#94a3b8'}
            strokeWidth="2"
          />
          {/* 3塁ベース */}
          <rect
            x="52"
            y="116"
            width="16"
            height="16"
            rx="2"
            transform="rotate(45 60 124)"
            fill={b3 ? '#fbbf24' : '#334155'}
            stroke={b3 ? '#fef08a' : '#94a3b8'}
            strokeWidth="2"
          />
          {/* ホームベース */}
          <polygon points="130,192 123,185 123,178 137,178 137,185" fill="#f8fafc" />
        </svg>

        {/* 走者名ラベル（点灯している塁のみ表示） */}
        {b2 && (
          <div className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full border border-amber-400/60 bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-bold text-amber-200 shadow">
            二走: {b2.name}
          </div>
        )}
        {b3 && (
          <div className="absolute left-1 top-[56%] -translate-y-1/2 rounded-full border border-amber-400/60 bg-slate-950/90 px-2 py-0.5 text-[10px] font-bold text-amber-200 shadow">
            三走: {b3.name}
          </div>
        )}
        {b1 && (
          <div className="absolute right-1 top-[56%] -translate-y-1/2 rounded-full border border-amber-400/60 bg-slate-950/90 px-2 py-0.5 text-[10px] font-bold text-amber-200 shadow">
            一走: {b1.name}
          </div>
        )}
      </div>
    </div>
  );
}
