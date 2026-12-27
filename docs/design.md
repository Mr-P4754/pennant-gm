# PENNANT GM — 基本設計・詳細設計書 v1.0

本ドキュメントは [requirements.md](./requirements.md) に基づき、**PENNANT GM** のシステム構成、マルチデバイス／PWA設計、データモデル、試合シミュレーションエンジン、経営・育成ロジック、UI構成を定義する。

---

## 1. システム全体アーキテクチャ

UI・状態管理・計算エンジン・永続化層を明確に分離し、**高速オート進行と1試合観戦／采配が同一のシミュレーションエンジンを共有する**構成とする。

```mermaid
flowchart TB
    subgraph Client["ブラウザ / PWA (GitHub Pages 静的配信)"]
        SW["Service Worker (Workbox)<br/>アセットPrecache / オフライン動作"]
        UI["UI Layer (React + Tailwind CSS)<br/>Mobile / Tablet / Desktop レスポンシブ"]
        Store["State Layer (Zustand)<br/>GameStore / MatchViewStore / UIStore"]
        Worker["Web Worker<br/>高速オート進行（1週/1月/シーズン）"]
        Engine["Core Engine (Pure TypeScript)<br/>PRNG / 試合ステートマシン / AI監督 / 経営・育成・オフシーズン"]
        DB["Persistence Layer (Dexie / IndexedDB)<br/>saves / snapshots / gameLogs"]
    end

    UI --> Store
    Store -->|"通常操作・1試合観戦/采配"| Engine
    Store -->|"大量試合スキップ"| Worker
    Worker --> Engine
    Store <-->|"非同期保存・遅延ロード"| DB
    SW -.->|"オフライン配信"| UI
```

### 設計上の重要原則
1. **エンジンの純粋性**: `src/engine/` 配下は React・DOM・IndexedDB に一切依存しない純粋な TypeScript とする。これにより Web Worker 実行および Vitest による高速回帰テストが容易になる。
2. **単一試合エンジンによる統一**: 1打席ずつ進めるステートマシン `MatchSession` を実装し、高速オート進行も「同じ `MatchSession` を采配コマンドなしでループ実行する」形に統一する。結果の整合性と統計バランスを一元管理できる。
3. **ストレージ分離による軽量化**: 複数年プレイ時のメモリ肥大化を防ぐため、最新状態（`snapshots`）には軽量な試合サマリー（スコア・勝敗投手）のみ保持し、詳細なボックススコア（`GameBoxScore`）は別テーブル（`gameLogs`）へ分離保存・遅延ロードする。

---

## 2. ディレクトリ構成

```text
pennant-gm/
├── .github/
│   └── workflows/
│       └── deploy.yml          # GitHub Pages 自動ビルド＆デプロイ
├── docs/
│   ├── requirements.md         # 要件定義書
│   └── design.md               # 本設計書
├── public/
│   ├── icons/
│   │   ├── icon-192.png        # PWAアイコン (192x192)
│   │   ├── icon-512.png        # PWAアイコン (512x512)
│   │   ├── icon-maskable.png   # Android Maskable アイコン
│   │   └── apple-touch-icon.png
│   └── favicon.svg
├── src/
│   ├── main.tsx
│   ├── App.tsx                 # HashRouter + PWA更新バナー + レイアウト
│   ├── index.css               # Tailwind CSS + Safe Area / テーマ変数
│   ├── types/                  # ドメイン型定義
│   │   ├── game.ts             # GameState, GameConfig, SeasonPhase
│   │   ├── team.ts             # Team, Lineup, Rotation, Finance, Facilities
│   │   ├── player.ts           # Player, Abilities, Stats, SpecialAbility
│   │   ├── match.ts            # MatchState, AtBatResult, BoxScore, Command
│   │   └── archive.ts          # Award, SeasonHistory, HallOfFame
│   ├── data/                   # 静的マスターデータ
│   │   ├── teams.ts            # 架空12球団・本拠地球場マスター
│   │   ├── names.ts            # 日本人／外国人選手名辞書
│   │   └── abilities.ts        # 特殊能力定義（効果係数・説明）
│   ├── engine/                 # 純粋TSシミュレーションコア
│   │   ├── prng.ts             # Mulberry32 シード付き乱数生成器
│   │   ├── rank.ts             # 0-100 ⇔ S-G ランク変換・総合力評価
│   │   ├── generator.ts        # 初期ロースター生成・ドラフト候補・外国人生成
│   │   ├── schedule.ts         # 60試合/143試合・交流戦・CS・日本シリーズ日程生成
│   │   ├── matchEngine.ts      # MatchSession（打席単位Play-by-Play・采配対応）
│   │   ├── aiManager.ts        # AI監督（スタメン・ローテ・継投・1/2軍入替）
│   │   ├── standings.ts        # 順位表・ゲーム差・マジック・個人ランキング算出
│   │   ├── growth.ts           # 練習成長・試合経験値・覚醒・加齢衰え・疲労/ケガ
│   │   ├── finance.ts          # 観客動員・収支計算・設備効果・オーナー評価
│   │   ├── offseason.ts        # タイトル表彰・契約更改・ドラフト・FA・トレード
│   │   └── seasonRunner.ts     # 日次/週次/月次/シーズン進行オーケストレーター
│   ├── workers/
│   │   └── simWorker.ts        # 大量試合スキップ用 Web Worker
│   ├── db/
│   │   ├── database.ts         # Dexie.js 定義（saves, snapshots, gameLogs）
│   │   └── serialization.ts    # JSONエクスポート／インポート・スキーマ検証
│   ├── store/
│   │   ├── useGameStore.ts     # メインゲーム状態・進行アクション
│   │   ├── useMatchStore.ts    # 観戦・采配中の一時セッション状態
│   │   └── useUIStore.ts       # トースト・モーダル・PWA更新・テーマ状態
│   ├── components/
│   │   ├── layout/             # AppShell（PC Sidebar / Tablet Rail / Mobile BottomNav）
│   │   ├── common/             # RankBadge, StatTable, Modal, PwaPrompt
│   │   ├── player/             # PlayerDetailModal, AbilityRadar, PitchArsenal
│   │   └── match/              # Scoreboard, DiamondViewSVG, PlayLog, StrategyPanel
│   └── pages/
│       ├── TitlePage.tsx       # タイトル・セーブスロット・ニューゲーム設定
│       ├── HomePage.tsx        # 日程カレンダー・進行操作・速報ニュース
│       ├── MatchPage.tsx       # 試合観戦・簡易采配・ボックススコア
│       ├── RosterPage.tsx      # オーダー・投手起用・1/2軍入替・育成方針
│       ├── StandingsPage.tsx   # 順位表・個人成績リーダーボード・試合結果
│       ├── FinancePage.tsx     # 経営収支・チケット・施策・設備投資
│       ├── OffseasonPage.tsx   # 表彰・契約更改・ドラフト・FA・トレード
│       └── ArchivePage.tsx     # 球団史・通算記録・殿堂入り・設定/バックアップ
├── tests/
│   └── engine/
│       ├── matchBalance.test.ts # 複数シーズン自動シミュレーション統計検証
│       ├── schedule.test.ts     # 60/143試合日程の整合性検証
│       └── finance.test.ts      # 収支・赤字ペナルティ動作検証
├── vite.config.ts              # Vite + vite-plugin-pwa + baseパス設定
└── package.json
```

---

## 3. マルチデバイス・レスポンシブ & PWA 設計

### 3.1 ブレークポイントとナビゲーション設計

| デバイス区分 | 幅（Tailwind） | ナビゲーション構造 | コンテンツ・テーブル最適化 |
| :--- | :--- | :--- | :--- |
| **Mobile** | `< 640px` (`default`) | **下部固定タブバー**（ホーム／編成／成績／経営／メニュー）＋ドロワー | 1カラムカード表示。成績表は**選手名列を左固定（sticky）＋横スクロール**。全ボタン最小 `44×44px`。 |
| **Tablet** | `640px〜1023px` (`sm`/`md`) | **左コンパクトアイコンレール**（幅 72px）＋ツールチップ | 2カラムグリッド（試合画面は左に球場＆スコア、右に実況ログ＆采配パネル）。縦横回転両対応。 |
| **Desktop** | `>= 1024px` (`lg`/`xl`) | **左固定サイドバー**（幅 240px、チームカラー・現在日付・資金常時表示） | 最大幅 `1440px` マルチカラムダッシュボード。全指標を一覧できる高密度テーブル。 |

### 3.2 モバイルUX配慮
- `min-h-[100dvh]` と `padding-bottom: env(safe-area-inset-bottom)` を適用し、iOS/Android のアドレスバー伸縮やホームインジケータによるUI隠れを防止。
- 画面上部の `viewport-fit=cover` を設定。
- タッチ操作でのオーダー入れ替えは、ドラッグ＆ドロップ依存を避け**「タップで選択 → 入れ替え先をタップ」方式**を基本とし、PC・スマホ共通で誤操作なく快適に操作できるようにする。

### 3.3 PWA & GitHub Pages 運用仕様
- **導入ライブラリ**: `vite-plugin-pwa`（Workbox `generateSW`）
- **GitHub Pages サブパス対策**:
  - `vite.config.ts` で `base: './'`（またはビルド時環境変数 `VITE_BASE_PATH`、例：`/pennant-gm/`）を設定。
  - Manifest の `start_url: './'`, `scope: './'` とし、サブパス配下でも正しくホーム画面起動・Service Worker 制御が効くようにする。
  - ルーティングは `HashRouter` を採用し、オフライン起動時や直接URLリロード時の 404 を完全に防止。
- **Web App Manifest 主要設定**:
  - `name`: `"PENNANT GM - プロ野球ペナント運営シミュレーション"`
  - `short_name`: `"PENNANT GM"`
  - `display`: `"standalone"`
  - `background_color`: `"#0f172a"` / `theme_color`: `"#0f172a"`
  - アイコン：`192x192`, `512x512`, `maskable` 用アイコンを SVG から生成して同梱。
- **キャッシュ & 更新戦略**:
  - ビルド成果物（JS / CSS / HTML / SVG / アイコン / Web Worker）をすべて Precache し、**初回アクセス後は完全オフラインでプレイ＆IndexedDBセーブ可能**。
  - `registerType: 'prompt'` を採用。新バージョン配信時は勝手にリロードせず、UI上に「アプリが更新されました［今すぐ更新］」トーストを表示してユーザー任意タイミングで反映する（試合観戦中のデータロスト防止）。
  - `beforeinstallprompt` を検知してタイトル画面・設定画面に「アプリとしてインストール」ボタンを表示（iOS Safari では共有メニューからの追加手順を簡易ガイド表示）。

---

## 4. 架空12球団・リーグマスター設計

著作権・商標に配慮した完全架空の2リーグ・12球団を定義する。各球団に固有の資金力・球場パークファクター・チームカラー・初期編成傾向を持たせ、選ぶ球団によって異なる経営＆育成体験を提供する。

### 4.1 セントラル・ユニオン（CU / DHなし・6球団）

| ID | 球団名 | 略称 | 本拠地球場（キャパ） | PF(HR/安打) | 初期資金 | 球団カラー / 特徴 |
| :--- | :--- | :---: | :--- | :---: | :---: | :--- |
| `TKY` | 東京エンペラーズ | 東 | メトロポリタンドーム (45,000) | 1.08 / 1.02 | S | 濃紺×オレンジ / 資金・人気トップ、即戦力重視 |
| `OSK` | 大阪サンダーズ | 阪 | なにわスタジアム (43,000) | 0.90 / 0.98 | A | 黒×ゴールド / 熱狂的ファン・投手優位の広い屋外球場 |
| `YKH` | 横浜ハーバーズ | 横 | ポートサイドパーク (34,000) | 1.12 / 1.05 | B | マリンブルー / 打者有利の屋外球場・強打線 |
| `NGY` | 名古屋ワイバーンズ | 名 | ミッドランドドーム (38,000) | 0.85 / 0.96 | B | ディープブルー / 広いドーム・投手力＆堅守 |
| `HRS` | 広島ルビーズ | 広 | せとうちフィールド (33,000) | 0.98 / 1.01 | C | クリムゾン / 堅実経営・機動力と若手育成力が高い |
| `SNJ` | 新宿スパローズ | 宿 | 明治グリーンパーク (31,000) | 1.15 / 1.04 | C | エメラルド / 本塁打が出やすい打撃特化型 |

### 4.2 パシフィック・フロンティア（PF / DHあり・6球団）

| ID | 球団名 | 略称 | 本拠地球場（キャパ） | PF(HR/安打) | 初期資金 | 球団カラー / 特徴 |
| :--- | :--- | :---: | :--- | :---: | :---: | :--- |
| `FUK` | 福岡フェニックス | 福 | ハカタアリーナドーム (40,000) | 1.03 / 1.01 | S | ゴールド×黒 / 潤沢な資金と圧倒的選手層 |
| `KOB` | 神戸オリオンズ | 神 | ベイサイドドーム (36,000) | 0.95 / 0.99 | A | ネイビー×金 / 本格派投手陣が軸の安定球団 |
| `SPR` | 札幌フロンティアーズ | 札 | ノーザンフィールド (35,000) | 1.02 / 1.00 | B | スカイブルー / 若手主体・新球場で将来性抜群 |
| `SND` | 仙台ブレイズ | 仙 | みちのくパーク (31,000) | 0.96 / 1.00 | B | ワインレッド / 地域密着型・バランスの取れた戦力 |
| `STM` | 埼玉グリフォンズ | 埼 | むさしのドーム (32,000) | 1.04 / 1.02 | C | ロイヤルブルー / パワー＆走力重視・育成型 |
| `MKH` | 幕張シーガルズ | 幕 | オーシャンマリン球場 (30,000) | 0.92 / 0.97 | C | モノトーン / 海風の影響で投手戦になりやすい |

---

## 5. データモデル設計（TypeScript 型仕様）

### 5.1 コア状態と設定

```ts
export type LeagueId = 'CU' | 'PF';
export type SeasonPhase =
  | 'PRE_SEASON'      // 開幕前準備
  | 'REGULAR_SEASON'  // ペナントレース
  | 'CLIMAX_FIRST'    // CSファースト
  | 'CLIMAX_FINAL'    // CSファイナル
  | 'JAPAN_SERIES'    // 日本シリーズ
  | 'OFF_AWARDS'      // 表彰・タイトル
  | 'OFF_CONTRACTS'   // 契約更改・戦力外・引退
  | 'OFF_DRAFT'       // ドラフト会議
  | 'OFF_SIGNINGS'    // FA・トレード・外国人・自由契約
  | 'OFF_FINANCE';    // 決算・設備投資・年次更新

export interface GameConfig {
  gamesPerSeason: 60 | 143;                // ニューゲーム時選択
  bankruptcyMode: 'penalty' | 'gameover';  // デフォルト: 'penalty'
  difficulty: 'easy' | 'normal' | 'hard';
  autoRosterForUser: boolean;              // 1軍/2軍自動管理オプション
}

export interface GameState {
  saveId: string;
  schemaVersion: number;
  seed: number;                            // PRNG現在状態
  year: number;                            // 例: 2026
  currentDateIndex: number;                // シーズン内の日付インデックス
  phase: SeasonPhase;
  userTeamId: string;
  config: GameConfig;

  teams: Record<string, Team>;
  players: Record<string, Player>;         // 全支配下＋自由契約選手
  schedule: ScheduleGame[];                // 当年の全試合（軽量サマリー）
  news: NewsItem[];                        // 最新100件程度のリーグニュース

  // 長期アーカイブ（Phase 4で拡張、Phase 1から器を用意）
  history: SeasonHistory[];
  hallOfFame: HallOfFameEntry[];
}
```

### 5.2 選手データ構造

```ts
export type Position = 'P' | 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF';
export type Hand = 'R' | 'L' | 'S'; // S=両打ち
export type PitchRole = 'STARTER' | 'RELIEVER' | 'CLOSER';
export type GrowthType = 'EARLY' | 'NORMAL' | 'LATE' | 'SUPER_LATE';
export type TrainingFocus =
  | 'BALANCED' | 'CONTACT' | 'POWER' | 'SPEED' | 'FIELDING'
  | 'VELOCITY' | 'CONTROL' | 'STAMINA' | 'BREAKING';

export interface PitchTypeEntry {
  type: 'SLIDER' | 'CURVE' | 'FORK' | 'CHANGEUP' | 'SINKER' | 'CUTTER' | 'SCHUT';
  level: number; // 1 〜 7
}

export interface BatterAbilities {
  trajectory: 1 | 2 | 3 | 4; // 弾道
  contact: number;           // ミート 0-100
  power: number;             // パワー 0-100
  speed: number;             // 走力 0-100
  arm: number;               // 肩力 0-100
  fielding: number;          // 守備力 0-100
  catching: number;          // 捕球 0-100
}

export interface PitcherAbilities {
  velocity: number;          // 球速 km/h (125-165)
  control: number;           // コントロール 0-100
  stamina: number;           // スタミナ 0-100
  pitches: PitchTypeEntry[]; // 最大5球種
  starterFit: number;        // 0-100
  relieverFit: number;       // 0-100
  closerFit: number;         // 0-100
}

export interface Player {
  id: string;
  name: string;
  teamId: string | null;     // null = 自由契約 / 引退
  isForeign: boolean;
  isRetired: boolean;
  uniformNumber: number;
  age: number;
  proYears: number;
  throwHand: 'R' | 'L';
  batHand: Hand;
  primaryPosition: Position;
  positionFit: Partial<Record<Position, number>>; // 0-100

  batter: BatterAbilities;
  pitcher?: PitcherAbilities; // 投手（および二刀流）のみ保持

  specialAbilities: string[]; // Phase 2で拡充
  condition: -2 | -1 | 0 | 1 | 2; // 絶不調(-2)〜絶好調(+2)
  fatigue: number;            // 0-100
  injuryDays: number;         // 0=健康

  growthType: GrowthType;
  potential: number;          // 0-100（育成上限目安）
  trainingFocus: TrainingFocus;
  awakened: boolean;

  salary: number;             // 万円単位（例: 1500 = 1500万円）
  contractYearsLeft: number;
  popularity: number;         // 0-100（観客動員・グッズ収入に寄与）
  faPoints: number;           // 1軍登録年数相当

  rosterStatus: 'ICHI_GUN' | 'NI_GUN';
  seasonStats: PlayerSeasonStats;
  careerStats: PlayerCareerStats;
}
```

### 5.3 球団・編成・経営データ構造

```ts
export interface LineupSlot {
  order: number;          // 1〜9
  playerId: string;
  position: Position | 'DH';
}

export interface FacilityLevels {
  training: number;       // 練習施設 Lv 1-5
  medical: number;        // 医療設備 Lv 1-5
  scouting: number;       // スカウト網 Lv 1-5
  stadium: number;        // 球場設備 Lv 1-5
}

export interface TeamFinance {
  funds: number;          // 保有資金（万円）
  ticketPrice: number;    // 平均チケット単価（円：2500〜6000）
  fanCount: number;       // ファン数（万人）
  sponsorRank: 1 | 2 | 3 | 4 | 5;
  yearlyIncome: FinanceBreakdown;
  yearlyExpense: FinanceBreakdown;
  consecutiveDeficitYears: number;
  ownerSatisfaction: number; // 0-100
  targetRank: number;        // オーナー順位目標 (1-6)
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  leagueId: LeagueId;
  primaryColor: string;
  secondaryColor: string;
  stadiumName: string;
  stadiumCapacity: number;
  parkFactorHR: number;
  parkFactorHit: number;

  lineupVsR: LineupSlot[];   // 対右オーダー（DHなし）
  lineupVsRDH: LineupSlot[]; // 対右オーダー（DHあり）
  lineupVsL: LineupSlot[];   // 対左オーダー（DHなし）
  lineupVsLDH: LineupSlot[]; // 対左オーダー（DHあり）

  rotation: string[];        // 先発ローテ (5-6人)
  rotationIndex: number;     // 次の先発インデックス
  relieverRoles: {
    closerId: string | null;
    setupIds: string[];      // 勝ちパターン
    middleIds: string[];     // 中継ぎ・ビハインド
  };

  facilities: FacilityLevels;
  finance: TeamFinance;
}
```

### 5.4 IndexedDB（Dexie.js）テーブル設計

| テーブル名 | 主キー / インデックス | 用途 |
| :--- | :--- | :--- |
| `saves` | `saveId`, `updatedAt` | タイトル画面のセーブスロット一覧表示用（球団名・年数・順位・最終保存日時など軽量メタのみ） |
| `snapshots` | `saveId` | `GameState` 本体。オートセーブおよび手動セーブ時に上書き保存 |
| `gameLogs` | `id` (`saveId + ':' + gameId`), `[saveId+year]`, `[saveId+year+dateIndex]` | 各試合の詳細 `GameBoxScore`（イニング表・全選手打撃/投手成績・本塁打ログ）。必要な試合を開いた時だけ取得 |

---

## 6. 試合シミュレーションエンジン詳細設計

### 6.1 決定論的 PRNG
- `Mulberry32` を採用し、セーブデータに現在シードを保持する。
- 同じシード・同じ編成なら同一の試合展開が再現できるため、バグ調査・バランス調整が容易。

### 6.2 打席解決モデル（Play-by-Play 確率計算）
NPB 基準統計（平均打率 `.253`、出塁率 `.315`、長打率 `.385`、防御率 `3.50`、三振率 `20.5%`、四死球率 `8.5%`、本塁打率 `2.3%`）をアンカーとし、投手と打者の実効能力差から対数オッズ比で確率を変動させる。

1. **実効能力算出**:
   - 調子補正：`condition * 3`（-6 〜 +6 ポイント相当）
   - 疲労ペナルティ：投手スタミナ消費が 80% 超過から球威・制球が段階的に低下（最大 -25）
   - 特殊能力補正（Phase 2）：チャンス時ミート/パワー加算、ピンチ時投手球威加算など
2. **打席イベント分岐（順序付き判定）**:
   - **Step 1（戦術アクション）**: 走者あり時に盗塁企図（走力＋積極性 vs 捕手肩力＋投手クイック）または送りバント／スクイズ／敬遠（采配コマンドまたはAI判断）
   - **Step 2（三振 vs 四死球 vs インプレー）**:
     - `P(SO)`：基準 `0.205` × 投手（球速・変化球合計）vs 打者（ミート）補正
     - `P(BB)`：基準 `0.085` × 投手（コントロール）vs 打者（ミート・選球）補正
     - 残り `1 - P(SO) - P(BB)` がインプレー（BIP）
   - **Step 3（本塁打判定）**:
     - BIP 内の本塁打率：基準 `0.032` × 打者（パワー・弾道）vs 投手（球速・被本塁打耐性）× 球場 `parkFactorHR`
   - **Step 4（安打・長打・凡打・併殺・エラー判定）**:
     - インプレー安打率（BABIP）：基準 `0.292` × 打者（ミート・走力）vs 守備側（チーム平均守備力・捕球）× 球場 `parkFactorHit`
     - 安打時は打者パワー・弾道・走力で単打／二塁打／三塁打へ配分
     - アウト時はゴロ／フライ比率から、1死未満・1塁走者ありでの併殺打、犠牲フライ、失策（守備側捕球依存）を判定
3. **球数・スタミナ消費と継投**:
   - 1打席あたり 1〜7 球（三振・四球は多め、凡打は少なめ）を消費。
   - 先発交代基準：スタミナ残量低下／球数超過（目安105〜120球）／ピンチでの失点リスク。7回以降リード時はセットアップ→9回抑えへ自動継投（采配モード時はユーザー判断を優先）。

### 6.3 観戦・采配用ステートマシン（`MatchSession`）
```ts
export type ManagerCommand =
  | { type: 'AUTO' }
  | { type: 'SWING'; mode: 'NORMAL' | 'POWER' | 'CONTACT' }
  | { type: 'BUNT' }
  | { type: 'SQUEEZE' }
  | { type: 'STEAL' }
  | { type: 'INTENTIONAL_WALK' }
  | { type: 'PINCH_HIT'; benchPlayerId: string }
  | { type: 'PINCH_RUN'; base: 1 | 2 | 3; benchPlayerId: string }
  | { type: 'CHANGE_PITCHER'; bullpenPlayerId: string }
  | { type: 'INFIELD_IN' }; // 前進守備
```
- `MatchSession.step(command?)` は1打席（または交代イベント）を実行し、`PlayByPlayEvent`（実況テキスト・スコア更新・走者遷移）を返す。
- 高速オート進行時は `session.runToEnd()` でループを回して `GameBoxScore` を即座に返す。

### 6.4 統計バランス自動検証基準（Vitest）
Phase 1 完了条件として、143試合×3シーズン（または10シーズン）の自動実行テストを通過させる。
- リーグ平均打率：`0.240 〜 0.270`
- リーグ平均防御率：`3.00 〜 4.10`
- 本塁打王（143試合）：`25 〜 50本`
- 規定打席到達者の最高打率：`0.305 〜 0.365`
- 1シーズン全858試合の計算時間：`3秒以内`（標準PC環境・Web Worker上）

---

## 7. 日程・育成・経営・オフシーズン詳細仕様

### 7.1 試合数モード別スケーリング（60試合 / 143試合）

| 項目 | スタンダード (143試合) | 短縮モード (60試合) | 算出ルール |
| :--- | :---: | :---: | :--- |
| 同一リーグ対戦 | 25試合 × 5球団 = 125試合 | 10試合 × 5球団 = 50試合 | ホーム/ビジター均等配分 |
| セ・パ交流戦 | 3試合 × 6球団 = 18試合 | 1〜2試合 × 6球団 = 10試合 | 隔年でホーム/ビジター入替 |
| 規定打席 | 443打席 | 186打席 | `Math.round(games * 3.1)` |
| 規定投球回 | 143回 | 60回 | `games` |
| 年間収支補正 | 1.0倍 | 試合収入に `143 / 60` 補正 | どちらのモードでも年間年俸との収支バランスを統一 |

### 7.2 球団経営・収支モデル
- **観客動員率（0.35 〜 1.00）**:
  - 基礎率（ファン数依存）＋ 順位ボーナス（上位ほど上昇）＋ チケット価格弾力性（適正価格 3,500円前後を基準に高すぎると動員減）＋ 球場設備Lvボーナス＋ 週末/交流戦ボーナス。
- **4種の設備投資（Lv1 → Lv5）**:

| 設備 | 投資効果（1Lvあたり） | アップグレード費用目安 |
| :--- | :--- | :--- |
| 練習施設 | 選手の練習成長効率 `+15%` | 1億 → 2億 → 4億 → 7億 |
| 医療設備 | 試合後の疲労回復 `+15%`・ケガ発生率 `-15%` | 1億 → 2億 → 4億 → 7億 |
| スカウト網 | ドラフト・外国人査定誤差 `-20%`・掘り出し物確率UP | 1億 → 2億 → 3.5億 → 6億 |
| 球場設備 | 球場キャパ `+2,500席`・グッズ単価 `+10%`・ファン増加率UP | 2億 → 4億 → 8億 → 15億 |

- **赤字・債務超過ペナルティ**:
  - `funds < 0` の状態（赤字状態）では：
    1. 新規設備投資および大型プロモーションの実行不可
    2. FA・高額外国人獲得の予算上限を大幅に制限
    3. オーナー満足度が低下し、赤字解消まで支出抑制警告を表示
  - `bankruptcyMode === 'penalty'`（デフォルト）：上記制限を受けながら継続可能（若手育成・主力トレード等で再建可能）。
  - `bankruptcyMode === 'gameover'`（任意設定）：`consecutiveDeficitYears >= 2` または `funds < -100000`（-10億円）で球団破綻（ゲームオーバー）。

### 7.3 成長・衰え・オフシーズンフロー
- **成長カーブ**:
  - 毎年オフに年齢×成長タイプに応じた基礎成長／衰えを適用＋シーズン中の練習方針・1軍/2軍出場経験値を能力へ加算。
  - 覚醒イベント：25歳以下・未覚醒選手に低確率で発生し、主要能力が大きく伸びるニュース演出。
- **ドラフト会議（Phase 3）**:
  - 高卒（18歳・将来性高）／大卒（22歳・バランス）／社会人（24歳・即戦力）を計70〜80名生成。
  - 1巡目は全12球団同時入札 → 競合時はクジ引き抽選（外れ1位入札あり）。2巡目以降は前年度順位ベースのウェーバー／逆ウェーバー制（最大5巡＋選択終了可）。
- **契約更改・FA・トレード（Phase 3）**:
  - 希望年俸は「WAR風貢献スコア × 基準単価 ＋ 前年年俸補正 ＋ 人気補正」で算出。
  - トレード成立判定は「相手球団のポジション別不足度 × 選手評価値（能力・年齢・年俸）」を比較して公平性を担保。

---

## 8. 画面設計・UIカラー規約

### 8.1 パワプロ風 能力ランク色分け（S〜G）
ダーク・ライト双方の背景で視認性を確保する共通バッジコンポーネント `RankBadge` を定義する。

| ランク | 数値レンジ | 推奨カラー（Tailwind 相当） |
| :---: | :---: | :--- |
| **S** | 90 〜 100 | マゼンタ / ピンク (`#ec4899`) |
| **A** | 80 〜 89 | ディープレッド (`#ef4444`) |
| **B** | 70 〜 79 | オレンジ (`#f97316`) |
| **C** | 60 〜 69 | アンバー / イエロー (`#eab308`) |
| **D** | 50 〜 59 | エメラルド / グリーン (`#22c55e`) |
| **E** | 40 〜 49 | スカイブルー (`#38bdf8`) |
| **F** | 30 〜 39 | インディゴ (`#6366f1`) |
| **G** | 0 〜 29 | スレートグレー (`#64748b`) |

### 8.2 ルーティング一覧（HashRouter）
- `#/` — タイトル・セーブスロット・ニューゲーム設定（球団選択・60/143試合・赤字ルール）
- `#/home` — ペナント進行ハブ（カレンダー、次戦プレビュー、1日/1週/1月/シーズン進行、ニュース）
- `#/match/:gameId` — 試合観戦・簡易采配・ボックススコア詳細
- `#/roster` — オーダー編成・先発ローテ/リリーフ・1軍/2軍入れ替え・育成方針
- `#/standings` — リーグ順位表・交流戦順位・個人打撃/投手リーダーボード・試合一覧
- `#/finance` — 球団経営（収支サマリー・チケット設定・施策・4種設備投資・オーナー評価）
- `#/offseason` — オフシーズン進行ウィザード（表彰→契約更改→ドラフト→補強→決算）
- `#/archive` — 球団史・歴代記録・殿堂入り・設定（JSONバックアップ/復元・PWAインストール）

---

## 9. Phase 1 (MVP) 実装ステップ計画

設計承認後、以下の順序で Phase 1 (MVP) を実装・検証する。

1. **Step 1: プロジェクト基盤＆PWA・GitHub Pages設定**
   - Vite + React + TypeScript + Tailwind CSS + Zustand + React Router + Dexie + Vitest + `vite-plugin-pwa` を構築
   - PWA アイコン・Manifest・GitHub Actions（`.github/workflows/deploy.yml`）を作成
2. **Step 2: 型定義・マスターデータ・選手/日程ジェネレータ**
   - 架空12球団マスター、日本人/外国人名辞書、初期ロースター生成、60/143試合＋交流戦日程生成
3. **Step 3: 試合シミュレーションエンジン＆AI監督＆統計バランス検証**
   - `MatchSession`（Play-by-Play）、AI監督、CS/日本シリーズ進行、基礎収支計算
   - Vitest による複数シーズン自動シミュレーション検証テストを作成・実行し、成績分布を調整
4. **Step 4: Web Worker & IndexedDB 永続化・ストア構築**
   - 高速シーズン進行 Worker、Dexie によるマルチスロットセーブ/ロード＆ボックススコア分離保存
5. **Step 5: マルチデバイス・レスポンシブ UI 実装（MVP画面一式）**
   - `AppShell`（PCサイドバー／タブレットレール／スマホ下部ナビ）＋ PWA更新通知
   - タイトル／ニューゲーム画面、ホーム（日程進行）、編成画面（オーダー・ローテ・1/2軍）、順位表・個人成績・ボックススコア画面、基礎経営サマリー画面
6. **Step 6: ビルド・テスト・実機サイズレスポンシブ動作確認**
   - `npm test` および `npm run build`（PWA Service Worker 生成含む）を確認し、開発サーバーで全画面フローを検証
