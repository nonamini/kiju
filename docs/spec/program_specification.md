# 棋樹（Kiju）プログラム仕様書

- **対象バージョン**: `v2.1.3`
- **パッケージ名**: `kiju`
- **ライセンス**: `GPL-3.0`
- **対象リポジトリ**: `nonamini/kiju`

---

## 1. 概要・技術スタック

**棋樹（Kiju）** は、将棋の多段階分岐定跡ツリー管理、忘却曲線（SRS）暗記ドリル、詰将棋、ブラウザ内 Wasm AI スパーリング・解析、戦績レポートを一貫して提供するクライアント中心型 Web / PWA / デスクトップ（Tauri）アプリケーションである。

### 1.1 主要技術スタック（`package.json` 準拠）

| レイヤー | 技術 / ライブラリ | バージョン | 用途 |
| --- | --- | --- | --- |
| UI フレームワーク | React / React DOM | `^18.3.1` | コンポーネント構成・状態管理 |
| 言語 | TypeScript（Strict Mode） | `~5.6.2` | 型安全なドメイン・UI 実装（`any` 禁止） |
| ビルドツール | Vite | `^6.0.1` | バンドル・HMR・PWA 静的資産配信 |
| ルーティング | `react-router-dom` | `^6.30.6` | SPA ルーティング（`basename` 対応） |
| スタイリング | Tailwind CSS | `^3.4.19` | レスポンシブ UI（PC / タブレット / モバイル） |
| 国際化 | `i18next` / `react-i18next` | `^24.2.3` / `^15.7.4` | 日英ロケール（`src/locales/ja.json`, `en.json`） |
| 将棋ドメイン | `shogi.js` / `json-kifu-format` | `^5.5.0` | 局面制御・合法手判定・KIF/CSA/JKF パース |
| AI エンジン | `fairy-stockfish-nnue.wasm` / `@multi-game-engines/adapter-fairy-stockfish-shogi` | `^1.1.12` / `^1.0.5` | ブラウザ内 Wasm/NNUE 思考・解析 |
| グラフ描画 | `chart.js` / `react-chartjs-2` | `^4.5.1` / `^5.3.1` | 評価値推移・レーダーチャート・戦績グラフ |
| クラウド / 認証 | `firebase` | `^13.0.0` | Google Auth・Firestore（BYOK 対応） |
| テスト | Vitest / Playwright | `^5.0.4` / `^1.66.0` | ユニットテスト・E2E テスト・スクリーンショット撮影 |
| デスクトップ | `@tauri-apps/cli` | `^2` | ローカル USI `.exe` 連携・ネイティブパッケージ |

---

## 2. システム全体アーキテクチャ

本アプリは **ローカルファースト（Local-First）** 設計を採用し、すべてのコア機能（棋譜管理・AI解析・対局・定跡ツリー・ドリル）がネットワーク非依存で動作する。クラウド同期（Firestore / Google Drive）はすべて任意（オプトイン / BYOK 対応）である。

```mermaid
flowchart TD
    UI["React UI (Pages & Components)"] --> Hooks["Custom Hooks (useBoardSession, useShogiEngine, useMatchSession, useOnlineStatus)"]
    Hooks --> Domain["Domain & Utils (shogi.js, JKF, sfenReverseSearch, treeHeatmap, aiCoachReport)"]
    Hooks --> Engine["Engine Layer (Wasm Worker / Custom NNUE / Local USI .exe / WebSocket USI)"]
    Domain --> LocalStore["Local Persistence (localStorage + IndexedDB)"]
    UI --> Sync["Optional Cloud Sync"]
    Sync --> Auth["/login.html (Non-COOP Auth Bridge)"]
    Auth --> Firebase["Firebase Auth & Firestore (BYOK + Quota Guard)"]
    Auth --> Drive["Google Drive API v3 (kiju-assets: Engine / Opening Book)"]
    LocalStore --> FolderSync["Local Folder Sync (File System Access API)"]
```

---

## 3. ディレクトリ・モジュール構成

| ディレクトリ | 主な責務 |
| --- | --- |
| `src/pages/` | ルート単位のページコンポーネント（`HomePage`, `SingleScreenStudioPage`, `DualStudioPage`, `KifuLibraryPage`, `JosekiTreePage`, `TacticsIndexPage`, `TacticsDetailPage`, `PlayersPage`, `StatsPage`, `RulebookPage`, `GuidePage`） |
| `src/components/` | 機能別 UI コンポーネント（`board/`, `studio/`, `kifu/`, `tree/`, `dashboard/`, `sparring/`, `settings/`, `onboarding/`, `layout/`, `diagram/`） |
| `src/hooks/` | 状態・ライフサイクル抽象化（`useBoardSession`, `useShogiEngine`, `useMatchSession`, `useDeviceLayout`, `useOnlineStatus`, `useStudioKeyboardShortcuts` 等） |
| `src/engine/` | 思考エンジン制御・プロファイル管理（`engineConfig.ts`, `customEngineModelStore.ts`, `shogiEngineBridge.ts`, `localUsiRuntime.ts`, `engineProtocolParser.ts`） |
| `src/services/` | 外部サービス連携（`firebase.ts`, `firestoreKifuSync.ts`, `firestoreQuotaGuard.ts`, `spotAnalysisSync.ts`, `cloudAssetStorage.ts`） |
| `src/utils/` | 純粋ドメインロジック・ストレージ操作（`kifuRecordStorage.ts`, `studioKifuStorage.ts`, `playerStorage.ts`, `tacticsStorage.ts`, `yaneuraBookDb.ts`, `sfenReverseSearch.ts`, `positionCrossReference.ts`, `treeHeatmap.ts`, `aiCoachReport.ts`, `cloudAssetSyncPolicy.ts`, `keyboardShortcuts.ts` 等） |
| `src/types/` | TypeScript 型定義（`kifuRecord.ts`, `shogi.ts`, `player.ts`, `tacticsNote.ts`, `srs.ts`, `quiz.ts`, `tsumego.ts`, `match.ts`, `evaluation.ts`, `freeBoardDiagram.ts` 等） |
| `src/locales/` | 多言語リソース（`ja.json`, `en.json`） |
| `public/` | Service Worker（`sw.js`）、PWA マニフェスト、Wasm エンジン資産、静的 About・マニュアル（`public/about/manual/`） |

---

## 4. ルーティング・画面設計

`src/App.tsx` の `AppShell` にて全ルートと共通シェル（オフラインバナー、ショートカット一覧、初回オンボーディング、設定モーダル、ナビゲーション）を統括する。

### 4.1 ルート一覧

| パス | コンポーネント | 概要 |
| --- | --- | --- |
| `/` | `HomePage` | ポータル画面（前回の続き再開バナー、コックピットカード、最近の棋譜） |
| `/studio` | `SingleScreenStudioPage` | メイン検討盤・対局・AI解析・特訓ドリル（**Keep-Alive 維持**） |
| `/dual-studio` | `DualStudioPage` | PC 向け 2画面盤面検討ワークスペース |
| `/library` | `KifuLibraryPage` | 棋譜ライブラリ（一括インポート・フィルタ・ソート・一括AI解析） |
| `/tree` | `JosekiTreePage` | インタラクティブ棋樹（定跡ツリー・ヒートマップ・指名手配バッジ） |
| `/tactics` | `TacticsIndexPage` | 定跡・手筋ノート一覧 |
| `/tactics/:id` | `TacticsDetailPage` | 定跡・手筋ノート詳細（テキスト・部分図・棋譜リンク） |
| `/players` | `PlayersPage` | 棋士図鑑・プレイヤー管理（棋風診断・プレイヤー統合） |
| `/stats` | `StatsPage` | 戦績・分析（AIコーチ上達レポート、自己診断、モチベーション指標） |
| `/rulebook` | `RulebookPage` | 将棋ルール・反則・駒の動きリファレンス |
| `/guide`, `/guide/:topic` | `GuidePage` | アプリ内ガイド（各トピックに画面キャプチャ付き） |

### 4.2 特殊画面アーキテクチャ
- **`/studio` の Keep-Alive 制御**:
  - 一度 `/studio` を開いた後は、`AppShell` 内でアンマウントせず `hidden` クラスで非表示保持し、思考中の Wasm Worker や盤面状態を維持する。
- **`/dual-studio` の 2画面連携**:
  - 左右に `/studio?embedded=1&pane=left|right` を同一オリジン `iframe`（`name="dual-studio-left" | "dual-studio-right"`）として埋め込み、親ウィンドウとの `postMessage` ブリッジで「左→右へ局面コピー（`DUAL_STUDIO_GET_STATE` / `DUAL_STUDIO_LOAD_JKF`）」および「手数同期（`DUAL_STUDIO_PLY_CHANGED` / `DUAL_STUDIO_STEP_PLY`）」を実現する。
  - 左右それぞれの状態は `joseki_tree_dual_studio_session` に保存され、ホーム画面の「今すぐ再開する」から 2画面状態のまま復元可能。

---

## 5. データモデル＆永続化設計

### 5.1 永続化ストレージの役割分担

| ストレージ | 保存対象 | 特徴 |
| --- | --- | --- |
| `localStorage` | `KifuRecord` メタデータ、プレイヤープロファイル、定跡ノート、SRS カード、クイズ/詰将棋プール、アプリ設定、同期カーソル | 高速同期アクセス（5〜10MB 制限対策として棋譜本体と分離可能） |
| `IndexedDB` | 棋譜大容量ペイロード（`jkfJson` / `rawKif`）、カスタム NNUE モデルバイナリ（`joseki_tree_engine_models_db`）、クラウド取込定跡ブック Blob（`joseki_tree_yaneura_book_blob_v1_*`）、ローカル定跡 `FileSystemFileHandle` | 大容量バイナリ・オフライン永続化に対応 |

### 5.2 主要エンティティ
- **`KifuRecord`** (`src/types/kifuRecord.ts`):
  - 統一棋譜モデル。`id`, `title`, `contentHash`, `source`（`studio` / `tree` / `import`）, `gameKind`（`pro` / `ladies` / `amateur` / `self` / `joseki` / `other`）, `senteName`, `goteName`, `sentePlayerId`, `gotePlayerId`, `openingId`, `openingName`, `matchDate`, `winner`, `totalPlies`, `jkfJson`, `rawKif`, `openingLine`（序盤サマリー配列）, `evaluationSummary`, `deletedAt`。
- **`ShogiPlayerProfile`** (`src/types/player.ts`):
  - 対局者プロファイル。`id`, `name`, `aliases`（表記揺れ吸収）, `category`（`user` / `ai` / `pro`）, `title`, `memo`, `deletedAt`。`mergePlayerProfiles` により複数プレイヤーを統合し、棋譜側の `sentePlayerId` / `gotePlayerId` を自動付け替え可能。
- **`TacticsNoteItem`** (`src/types/tacticsNote.ts`):
  - 定跡・手筋ノート。`id`, `category`, `title`, `sfen`, `boardRows`（5x5 等）, `moves`, `jkfJson`, `branches`, `freeBlocks`（テキスト・棋譜リンク・部分図・長所/弱点）。
- **`EngineProfile` / `BookProfile`**:
  - 思考エンジンと定跡ブックの登録情報。

---

## 6. AI エンジン・分析・定跡機能仕様

### 6.1 思考エンジントランスポート（`src/engine/engineConfig.ts`）
1. `builtin-wasm`: 標準内蔵 Fairy-Stockfish 14（SharedArrayBuffer 並列探索対応）
2. `custom-nnue`: ユーザーが登録または Google Drive から取り込んだ NNUE 評価関数（IndexedDB 保存）
3. `local-exe`: Tauri / Vite dev ブリッジ経由のローカル USI 実行ファイル（`.exe`）
4. `websocket-usi`: 外部 WebSocket USI エンジンサーバー接続

### 6.2 分析・可視化・コーチング機能
- **局面横断リファレンス**（`src/utils/sfenReverseSearch.ts`, `src/utils/positionCrossReference.ts`）:
  - 現在の SFEN（手数除外キー）でライブラリ内を逆引きし、「すべて / 自戦譜 / プロ棋譜 / 研究・定跡 / 定跡ノート」に分類。次の一手の採用回数・先後勝数を集計表示する。
- **ヒートマップ棋樹**（`src/utils/treeHeatmap.ts`, `JosekiTreeVisualizer.tsx`）:
  - `default` / `win_rate`（勝率）/ `mastery`（習熟度）/ `blunder_rate`（悪手率）の 4モード配色と、自戦あり・プロ棋譜 0局の分岐を示す `! 指名手配` バッジを提供する。
- **AI コーチ上達レポート**（`src/utils/aiCoachReport.ts`, `AiCoachReportSection.tsx`）:
  - 週次（7日間）/ 月次（30日間）で対局数・勝率・平均悪手数・SRS 復習数を前期間と比較し、具体的な改善アクションを提示する。

---

## 7. 認証・クラウド同期・セキュリティ仕様

### 7.1 COOP + COEP 環境と `/login.html` ブリッジ
- メインアプリは Wasm の `SharedArrayBuffer` を有効化するため `Cross-Origin-Opener-Policy: same-origin` および `Cross-Origin-Embedder-Policy` を付与して動作する。
- COOP/COEP 下では `signInWithPopup` の iframe リレーが遮断されるため、Google ログインおよび Google Drive OAuth 認可は **分離ヘッダを持たない専用ページ `/login.html`（`src/login.ts`）** を経由して実行する。
- リダイレクト時は `import.meta.env.BASE_URL` を付与し、ローカル（`/login.html`）と GitHub Pages（`/kiju/login.html`）の双方で 404 を防止する。

### 7.2 Firestore 同期とクォータ保護（`src/services/firestoreKifuSync.ts`, `firestoreQuotaGuard.ts`）
- **増分同期**: コレクション別の `pullCursor` / `pushCursor`（`updatedAt` ベース）とクールダウン制御・in-flight 重複排除により Spark プランの読み取り枠を保護する。
- **ネスト配列対策**: Firestore は 2次元配列を許容しないため、`TacticsNoteItem.boardRows`（`string[][]`）は書き込み時に `boardRowsJson` 文字列へシリアライズし、読み込み時に復元する（`serializeTacticForFirestore` / `deserializeTacticFromFirestore`）。

### 7.3 Google Drive 任意同期（`src/services/cloudAssetStorage.ts`, `cloudAssetSyncPolicy.ts`）
- `drive.file` スコープを用いてユーザー自身の Google Drive 上の `kiju-assets` フォルダへ評価関数（`.nnue` / `.bin`）や定跡ブック（`.db` / `.sbk`）をアップロード・一覧・取込（自動登録）・削除できる。
- `appProperties.kijuLabel` に表示名を保存し、50MB 超で容量確認ダイアログ、200MB 超でアップロード制限を行う。

---

## 8. PWA・オフライン・UX 仕様

- **Service Worker**（`public/sw.js`, `CACHE_NAME = 'joseki-tree-pwa-v4'`）:
  - `/__`（Firebase Auth）と `/login.html` はバイパス。
  - `/assets/`, `/engine/`, `/models/`, 画像・Wasm ファイルは Cache-First、HTML ナビゲーションは Network-First（オフライン時はキャッシュフォールバック）。
- **オフライン状態バナー**（`useOnlineStatus.ts`, `OfflineStatusBanner.tsx`）:
  - オフライン検知時に画面上部へ通知を表示。
- **統一キーボードショートカット**（`keyboardShortcuts.ts`, `KeyboardShortcutsModal.tsx`）:
  - 入力欄以外の場所で `?` キーによりショートカット一覧モーダルを開閉、`Alt + 1〜6` で主要 6画面へ直接移動可能。
- **初回オンボーディング**（`OnboardingWizardModal.tsx`）:
  - 棋譜 0件の初回アクセス時に 3ステップの導入ウィザードを表示（完了・スキップ後は `localStorage` に記録）。

---

## 9. 開発・テスト・ビルド・リリース運用

- **主要コマンド**:
  - `npm run dev` / `npm run dev:https`: 開発サーバー起動
  - `npm run type-check`: `tsc --noEmit`（0エラー必須）
  - `npm test`: `vitest run` によるユニットテスト実行
  - `npm run test:e2e`: Playwright E2E テスト実行
  - `npm run build`: `tsc && vite build` による本番ビルド
- **ブランチ・リリース運用**:
  - `main` への直接プッシュは禁止。機能・修正ごとにブランチを作成し、`gh pr create` で PR を作成、ユーザー確認・マージ後に `vX.Y.Z` タグを付与する。
