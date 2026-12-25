# 棋樹 (joseki-tree) - オリジナル将棋エンジン仕様書 (電脳棋樹・零式 / KijuEngine Spec)

本書は、`joseki-tree` に標準搭載しつつも**完全に独立した USI 準拠オリジナル将棋エンジン（表示名：`電脳棋樹・零式` / USI `id name`: `DennoKiju-Type0` / コードネーム：`kiju`）**の設計・機能・外部連携仕様を定義する。
外部将棋GUI（ShogiGUI / 将棋所 / ShogiHome 等）での単体動作と、`joseki-tree`（PC・スマホブラウザ）での高度な学習・スパーリング連携の両立を目的とする。

- **表示名（和名）**: `電脳棋樹・零式`（将来的に `壱式`・`弐式` 等へシリーズ展開）
- **USI `id name`**: `DennoKiju-Type0`（外部GUI文字化け防止のASCII表記）
- **コードネーム / クレート**: `kiju`（`kiju-core` / `kiju-usi` / `kiju-wasm`）

---

## 1. 概要と設計思想

### 1.1 基本方針
- **完全独立・USIプロトコル100%準拠**:
  - エンジン本体は `joseki-tree` の存在を一切知らず、標準的な USI プロトコル（`usi`, `setoption`, `position`, `go`, `stop`, `quit`）のみで動作する。
  - これにより、**外部アプリ（ShogiGUI 等）で `.exe` を読み込んだ際も、アプリ連携機能が邪魔をすることなく（未指定時はデフォルト動作となり）、すべてのエンジン機能（棋風・接待将棋・駒落ち・定跡）をそのまま利用できる**。
- **ライセンスクリーンなスクラッチ実装**:
  - 外部エンジンのライセンス制約を受けない独自実装とし、`joseki-tree` の標準内蔵エンジンとして配布・実行可能にする。
- **アプリ連携は「外側の変換レイヤー」で実現**:
  - `joseki-tree` 側の TypeScript レイヤーが、定跡ノート・棋樹・棋譜・成績データを解析し、エンジンが解釈できる **定跡データ** と **USIオプション値** に変換して注入する。

### 1.2 コアの確立とデータ駆動カスタマイズ性の両立（ゼロ再コンパイル拡張）
将棋エンジンとしての高速なコア（盤面・合法手生成・探索・時間管理・特徴量抽出）は `kiju-core` に堅牢に実装し、一方で「棋風・評価重み・ゆらぎ・時間配分・定跡」はすべて **外部プロファイル JSON（`.kiju-profile.json`）** として宣言的に分離する。これにより、**配布後にソースコードを一切改変・再コンパイルすることなく、誰でも新しいAI人格やアイデアをJSONファイルとして作成・共有・導入できる**。

- **探索速度ペナルティゼロ**: JSON は起動時／切替時に1回だけパースしてメモリ上のフラットな数値配列・構造体（`CompiledProfileParams`）へ展開するため、探索中のオーバーヘッドはゼロ。
- **外部カスタマイズ可能な領域**:
  1. **駒の価値・成りボーナス**: 駒種ごとの基礎点・成り価値。
  2. **81マス位置価値（PST）＆ 筋・段ボーナス**: 駒ごとの配置好悪（例：中住まい・中央玉志向、5筋位取り偏愛、端歩偏愛など）。
  3. **評価特徴量の重み**: 玉の安全度、相手玉への近接攻撃力、駒の利き（Mobility）、自陣連結・手厚さ、遊び駒ペナルティ等。
  4. **意思決定・ゆらぎ・接待カーブ**: 序盤/中盤/終盤ごとの `TargetScore`、ボルツマン `FluctuationMargin`、`PracticalityWeight`、悪手・詰み見逃しフィルタ。
  5. **時間配分カーブ**: 序盤/中盤/終盤の消費比率、難所長考倍率、早指し・ブラフ確率、詰み思考ウェイト係数。
  6. **紐づけ定跡**: 外部定跡ファイル参照またはプロファイル内インライン定跡。
- **配布・導入 UX**:
  - **`kiju-usi` (`.exe`)**: 起動時に実行ファイルと同階層の `./profiles/*.json` を自動スキャンして USI `combo` 選択肢に自動登録し、`ProfileFile` パス指定にも対応。ShogiGUI 等でも `profiles/` フォルダに JSON を置くだけで即座に新AIを選べる。
  - **`kiju-wasm`**: Worker の `load_profile_json(&str)` API 経由で直接読み込み、PC・スマホブラウザ上でプロファイルのインポート／エクスポート／共有が可能。
- **上書き優先順位**: 内蔵アーキタイプ（同一スキーマで定義） → 外部プロファイル JSON → 個別 USI `setoption` による微調整。

---

## 2. アーキテクチャ & クロスプラットフォーム

### 2.1 Rust ワークスペース構成とソース管理
エンジン本体は `engines/kiju-engine/` 配下に独立した Rust ワークスペースとして配置する（`package.json` とは完全に疎結合、`engines/kiju-engine/target/` は `.gitignore` 対象）。将来的に単体エンジンとして別リポジトリへ切り出す場合は `git subtree split --prefix=engines/kiju-engine` で履歴ごと独立可能とする。

```text
engines/kiju-engine/ (Rust Workspace)
├── kiju-core   # 盤面表現(Bitboard)・合法手生成(駒落ち対応)・探索・評価関数・定跡・おもしろモード
├── kiju-usi    # ネイティブ CLI / USI 実行ファイル (.exe) -> ShogiGUI / 将棋所 / ローカル連携用
└── kiju-wasm   # WebAssembly (.wasm) + Web Worker ラッパー -> joseki-tree (PC・スマホブラウザ) 用
```

### 2.2 モバイル・ブラウザ最適化
- **メモリ制御 (`USI_Hash`)**:
  - PC ブラウザ / ネイティブ: 64MB 〜 256MB
  - スマホブラウザ: 16MB 〜 32MB へ自動スケーリングし、メモリ不足によるタブクラッシュを防ぐ。
- **シングルスレッド協調型探索 (`step_search`)**:
  - Firebase Google ログインの制約（`Cross-Origin-Opener-Policy: same-origin` を設定できない）により `SharedArrayBuffer` ベースのマルチスレッド Wasm は使用しない。
  - シングルスレッドの Web Worker 上でも `stop` や局面切り替えにミリ秒単位で即応できるよう、`kiju-core` の探索器は **一定ノード数（例：2,000〜5,000ノード）ごとに制御を返すステップ実行（ステートマシン）** に対応する。

### 2.3 `joseki-tree` との統合パス
- 既存の統合エンジンブリッジ（`src/engine/shogiEngineBridge.ts`）およびエンジンレジストリ（`src/engine/engineConfig.ts`）に `DennoKiju-Type0`（`電脳棋樹・零式`）を登録する。
- **専用 Worker 分離 (`kijuBridgeWorker`)**: 既存の `stockfishBridgeWorker.js` に同居させず、同じ `EngineCommand` / `EngineMessage` を喋る専用 Worker を分離し、スマホブラウザでの Wasm 二重メモリ確保を防ぐ。
- **USI `go` 時間パラメータ連携**: Phase 1 統合時に `src/engine/engineProtocolParser.ts` の `formatGoCommand` を拡張し、`btime` / `wtime` / `binc` / `winc` のみを指定した場合でも `depth 8` へフォールバックせず時間制御をそのままエンジンへ渡せるようにする。
- ネイティブ版は `local-exe` として既存UIからシームレスに切り替え可能とする。

---

## 3. コアエンジン仕様

### 3.1 盤面・ルール・終局判定・駒落ち対応
- **Bitboard ベースの高速盤面表現** と完全な合法手生成（打ち歩詰め・二歩・王手放置等の反則回避を含む）。
- **終局・反則ルール完全対応（外部GUI対局必須要件）**:
  - **千日手 ＆ 連続王手の千日手**: 同一局面4回を検知し、王手をかけ続けている側の反則負けとなる手順を探索内で回避する。
  - **投了 (`bestmove resign`)**: `ResignThreshold`（既定 `-3000cp`）を下回った場合に投了する（※`PlayMode` が `Entertain` / `WorstMove` の場合は自動投了を無効化）。
  - **入玉宣言 (`bestmove win`)**: 27点法/28点法による入玉宣言勝ち判定に対応する。
- **任意 SFEN ＆ 駒落ち完全対応**:
  - 平手だけでなく、香落ち・角落ち・飛車落ち・飛香落ち・二枚落ち・四枚落ち・六枚落ち・八枚落ちなど、任意の駒落ち SFEN および先手・上手どちらの手番スタートにも完全対応する。

#### 3.1.1 盤面層の段階的完全オリジナル化方針 (A → B)
最終的に外部将棋クレートに一切依存しない **100% フルスクラッチ（B）** へ移行するため、Phase 1（A：既存クレート活用）の時点から以下の4つの設計境界を厳守する：
1. **盤面抽象化境界の徹底**: 外部クレートの型を探索・評価関数に直接漏らさず、`kiju-core` 内の自前 `Board` 抽象化（トレイト/ラッパー）経由でのみ盤面操作を行う。
2. **自前コンパクト型と差分 `StateInfo` スタック**: 指し手（`Move`: `u16`/`u32`）、局面ハッシュ（`ZobristHash`: `u64`）、駒割スコア、王手履歴を `Board` 境界内の `StateInfo` スタックで最初から差分管理し、Phase 2 移行時に探索・置換表コードを無傷で維持する。
3. **`make_move` / `unmake_move` インターフェース**: 探索側は `clone()` ではなく差分更新インターフェースで盤面を進める設計とし、B 換装時に探索コードを変更不要にする。
4. **A をオラクルとした差分自動テスト**: Phase 1 で Perft テストや打ち歩詰め・二歩・駒落ち SFEN のエッジケーステストを整備し、Phase 2 で自前 Bitboard（B）へ差し替える際の 100% 正当性検証に用いる。

### 3.2 探索アルゴリズムと時間制御
- **反復深化 (Iterative Deepening)** ＋ **時間管理 (Time Manager)**:
  - `movetime`（1手N秒）、`byoyomi`、`btime` / `wtime` / `binc` / `winc` に対応。
  - `UseFullTime = false`（既定）時は定跡ヒット・最短詰み確定・次深さ未完了見込みで早期打ち切りし、`UseFullTime = true` 時は `割当時間 - MinimumThinkingTime` まで反復深化を継続して時間いっぱい思考する。
  - **最短詰み確定即指し ＆ 思考ウェイト (`MateThinkDelay`)**: 既定では「見つけた詰み手数と同じ深さまで読み切って最短詰みが確定した瞬間」に即指しする。`MateThinkDelay = true` の場合は、5手以上の長手数詰み等を0.1秒でノータイム指しする機械的挙動を避け、詰み手数に応じた人間らしい思考時間（読んだふりウェイト／追加確認）を置いてから指す（残時間・秒読み安全マージンは厳守）。
  - **人間らしい思考リズム・緩急制御 (`HumanTimePacing`)**: 持ち時間制（`btime` / `wtime`）において機械的な均等配分ではなく、取り返しや明らかな手は早見え即指しし、形勢分岐やPVが揺れる難所では長考（2〜4倍の予算配分）を行い、さらに中終盤で急所の手を即指しして相手にプレッシャーをかけるブラフ的緩急などを演出する。
  - **持ち時間スケール自動判定（早指し戦 vs 長時間・本格戦）**: 対局開始時の初期持ち時間設定から対局スケールを相対判定し、人間的な思考スタイルを切り替える：
    - **早指し戦（Blitz / Bullet：3分切れ負け・1手10秒等）**: 直感（浅い探索・第一感）を優先してテンポよく指し（`FluctuationMargin` もやや広めに確保）、形勢が大きく割れる要所でのみ立ち止まって思考する。
    - **長時間・本格戦（Standard / Long：10〜30分＋秒読み等）**: 序盤（小気味よく定跡進行）・中盤（主力予算を計画配分して深く構想）・終盤（秒読み・寄せ）へ計画的に時間配分する。ただし中盤で難解な局面（高 `UncertaintyCp`）が連続した場合は、人間同様に持ち時間を使い切って終盤が秒読みに突入し、直感・勢い寄りの指し手へ変化するドラマを再現する。
- **PVS (Principal Variation Search / Alpha-Beta)**
- **静止探索 (Quiescence Search)**（駒の取り合い・王手による水平線効果の抑制）
- **置換表 (Transposition Table)**（Zobrist Hashing）
- **手の並び替え (Move Ordering)**（TT手、MVV-LVA、Killer Heuristic、History Heuristic）
- **枝刈り・探索延長**（LMR: Late Move Reduction、Null Move Pruning、Check Extension）
- **Multi-PV 対応**（上位複数手の同時評価・候補手出力）

### 3.3 評価関数（2段階構成）
1. **Phase 1：古典評価関数（アマ三〜五段ターゲット ＋ 棋風カスタム重視）**
   - 駒割（Material）＋ 駒の位置価値（PST）＋ 玉の安全度（King Safety）＋ 駒の利き・働き（Mobility）＋ **ネイティブ棋風重みベクトル** ＋ 駒落ち補正。
   - 探索の葉ノード自体に棋風パラメータを組み込むことで、後付けではない「本物の棋風」を実現する。
   - **初心者〜級位者モード**: `DepthLimit`（深さ1〜3）、`EvalNoise`（評価値揺らぎ）、詰み見落とし率の制御により、自然な弱さを再現する。
2. **Phase 2（ロードマップ Phase 3）：軽量 NNUE 評価関数（ウォーズ七段クラスターゲット）**
   - 高段者とも互角以上に戦うため、機械学習ベースの軽量 NNUE 評価関数を追加する。
   - **モバイル向けサイズ最適化**: 1〜4MB 級の軽量アーキテクチャを採用し、Web 版は `customEngineModelStore.ts`（IndexedDB）でオンデマンド取得・ローカルキャッシュする。
   - **クリーンライセンス学習方針**: 公開リポジトリ（`nonamini/kiju`）の性質上、他エンジンの評価値蒸留や規約違反棋譜は一切使用せず、**電脳棋樹自身の自己対局（Self-Play）** または **CC0 / パーミッシブライセンスのオープンデータのみ** で学習する。
   - エンジン内部で「古典評価モード（棋風カスタム重視）」と「軽量 NNUE モード（ガチ強さ重視）」を USI オプションで切り替え可能とする。

### 3.4 思考の可視化（Explainable AI）
- USI の `info string` 等を活用し、評価値の内訳（例：`breakdown material=120 king_safety=80 mobility=45 attack=60 uncertainty=140 ease=75`）を任意で出力する。
  - `uncertainty`: 探索深さごとの評価値振れ幅や Multi-PV 差分から算出した「評価値のゆらぎ幅・難解度（cp）」。
  - `ease`: 指しやすさ・手厚さスコア。
- `joseki-tree` 側の検討・解説 UI で「なぜ AI がこの手を好んだのか」「この局面がどれくらい難解（ゆらいでいる）か」を言語化・グラフ化できるようにする。

---

## 4. USIオプション & おもしろ機能仕様

すべての機能は標準 USI `setoption name <Name> value <Value>` で制御する。

### 4.1 強さ・探索・時間制御
| オプション名 | 型 / 範囲 | 説明 |
| :--- | :--- | :--- |
| `SkillLevel` | spin (0 〜 20) | 総合的な強さ（0: 超初心者 〜 20: 最大実力）。 |
| `DepthLimit` | spin (0 〜 30) | 最大探索深さ制限（0 は無制限）。 |
| `NodeLimit` | spin (0 〜 10000000) | 最大探索ノード数制限（0 は無制限）。 |
| `EvalNoise` | spin (0 〜 500) | 評価値に加えるランダム揺らぎ幅（cp）。 |
| `MinimumThinkingTime` | spin (0 〜 2000, default: 150) | 通信遅延等による時間切れを防ぐ安全マージン（ms）。 |
| `UseFullTime` | check (default: false) | `true` の場合、早期打ち切りを行わず `割当時間 - MinimumThinkingTime` まで時間いっぱい思考する（`DepthLimit`・詰み確定時は除く）。 |
| `MateThinkDelay` | check (default: false) | `true` の場合、詰み発見時も即指しせず、詰み手数に応じた人間らしい思考時間（読んだふりウェイト）を置いてから指す。 |
| `HumanTimePacing` | combo (`Off` / `Natural` / `RapidBluff` / `DeepThinker`, default: `Off`) | 持ち時間制対局での人間的な緩急制御（早見え即指し・難所での長考・中終盤のブラフ的即指し等の揺らぎ）。 |
| `SlowMover` | spin (10 〜 300, default: 100) | 切れ負け・フィッシャー時の時間消費積極度（%）。 |
| `ResignThreshold` | spin (-10000 〜 0, default: -3000) | 自動投了する評価値閾値（`Entertain` / `WorstMove` 時は無効）。 |

### 4.2 スタイル原型（4大アーキタイプ）・棋風・外部プロファイル
| オプション名 | 型 / 範囲 | 説明 |
| :--- | :--- | :--- |
| `StyleArchetype` | combo (`ModernAI` / `ProOrthodox` / `LadiesAttack` / `AmateurTop` / `Custom`, default: `ModernAI`) | 4大棋風アーキタイプ：<br>・`ModernAI`（AI流）：囲いの形より全体の利き（Mobility）重視、居飛車・バランス志向、ゆらぎゼロ。<br>・`ProOrthodox`（プロ棋士流）：深い序盤定跡、手厚さ・自陣連結重視、遊び駒ペナルティ強、計画的長時間配分。<br>・`LadiesAttack`（女流棋士流）：振り飛車・対抗形志向（`FuribishaBias` 高め）、美濃/穴熊からの積極的な攻め将棋。<br>・`AmateurTop`（アマトップ流）：急戦・端攻め重視、劣勢時の局面複雑化（勝負手）最大化、`RapidBluff` 時間攻め。 |
| `ProfileFile` | string (default: empty) | 外部 `.kiju-profile.json` ファイルパスを指定して読み込む（ShogiGUI 等でのゼロ再コンパイル拡張用）。 |
| `Aggressiveness` | spin (-100 〜 100) | -100（堅陣・持久戦）〜 +100（超攻撃・攻め重視）。 |
| `KingSafetyWeight` | spin (0 〜 200) | 自玉の囲い・安全度の重視度（%）。 |
| `EdgeAttackBias` | spin (0 〜 100) | 1筋・9筋の端歩突き・端攻めの加点バイアス。 |
| `FuribishaBias` | spin (-100 〜 100) | 負で居飛車志向、正で振り飛車志向（序盤の飛車振り加点）。 |
| `MaterialWeight` | spin (50 〜 150) | 駒得重視度（%）。低いほど駒損を恐れず捌き・スピードを重視。 |
| `Contempt` | spin (-100 〜 100) | 千日手・引き分けへの嫌悪度。 |
| `HandicapMode` | check (true / false) | 駒落ち上手番時に、駒損を理由に消極的になりすぎないよう評価を補正。初期局面の基準評価値 $S_0$ を保持し、`Entertain` の `TargetScore` も $S_0$ からの相対差で判定する。 |

### 4.3 対局モード・人間流ゆらぎ・おもしろ機能 (`PlayMode`)
`Entertain` / `WorstMove` では、全合法手を浅い深さ（`depth - 3`、広めの窓）でスキャンして候補を絞ったうえで上位 $K$ 手を本探索する **2段階ルート評価** を採用し、探索速度の低下と枝刈り誤差を防ぐ。

また、`HumanPractical`（人間流・ゆらぎ／大局観モード）では、0・1の理論最善手のみを追うのではなく以下のロジックで人間的な思考・創造性を再現する：
1. **評価値の「ゆらぎ幅（`UncertaintyCp`）」認識**: 探索深さごとの評価値振れ幅や Multi-PV 差分から局面の難解度・不確実性を捉える。
2. **指しやすさ・手厚さと「勝負のアヤ」**: リード・互角時は「多少ゆらいでも崩れにくい手厚い手」を好み、劣勢時は「相手側の正解手が狭く人間が最も間違えやすい複雑な局面」へ誘導する（`PracticalityWeight`）。
3. **多様性・遊びの確保**: `FluctuationMargin` 内の成立する候補手からボルツマン分布（ソフトマックス）で確率選択し、画一化を防ぐ。
4. **持ち時間スケール連動**: `HumanTimePacing` と連動し、早指しでは直感優先、長時間戦では計画配分（および難局連続による終盤秒読み突入）を行う。

| オプション名 | 値 / 説明 |
| :--- | :--- |
| `PlayMode` | `Normal`（通常最善手） / `HumanPractical`（人間流・ゆらぎ） / `Entertain`（接待将棋） / `WorstMove`（最悪手モード） |
| `FluctuationMargin` | spin (0 〜 500, default: 100) — `HumanPractical` 時に「一局の将棋として許容できる」とみなす評価値ゆらぎ幅（cp）。 |
| `PracticalityWeight` | spin (0 〜 100, default: 70) — `HumanPractical` 時の指しやすさ（手厚さ）・勝負手（複雑化）の重視度。 |
| `TargetScore` | spin (-3000 〜 3000, default: 0) — `Entertain` モード時の目標評価値（cp）。 |
| `EntertainMargin` | spin (50 〜 1000, default: 150) — 目標評価値からの許容幅（cp）。AI側がこれ以上有利になりそうな場合、互角（`TargetScore`）に最も戻る手を選択する。 |
| `AvoidObviousBlunder` | check (true / false, default: true) — `Entertain` 時に SEE（駒の取り合い損得）による露骨なタダ捨てや直前マスの手戻しにペナルティを与え、自然な緩手を優先する。 |
| `MissMateInEntertain` | check (true / false, default: true) — `Entertain` 時に相手玉の即詰みを見逃し、寄せ・必至に留める（自玉の詰み回避は維持）。 |
| `AvoidImmediateMate` | check (true / false, default: true) — `WorstMove` 時に「即詰みになる手」だけは回避するかどうか。 |

---

## 5. 定跡ファイル仕様

- **フォーマット**: やねうら王 `standard_book.db` 互換の軽量テキスト定跡フォーマット（SFEN ＋ 候補手 ＋ 評価値 ＋ 出現頻度/重み）。
- **SFEN キー正規化**: 手順前後による合流でもヒットするよう、定跡の検索キーは末尾の手数フィールド（第4フィールド）を除いた **正規化 SFEN（盤面＋手番＋持駒）** とする。
- **ネイティブ版 (`kiju-usi`)**: `BookFile` オプションでローカルの `.db` ファイルパスを指定して読み込み。
- **Wasm版 (`kiju-wasm`)**: USI `setoption` の1行制約による改行崩壊を避けるため、Worker メッセージ経由で Wasm の `load_book_data(&str)` API を直接呼び出してメモリ上へ注入する。

---

## 6. `joseki-tree` アプリ連携仕様（アプリ側変換レイヤー）

以下の連携機能はすべて **`joseki-tree` アプリ側（TypeScript）がデータ変換を行ってエンジンへ注入する** ものであり、外部アプリ（ShogiGUI 等）でエンジン単体を使う場合は一切関与しない。

1. **棋士図鑑（N局以上取り込んだ棋士）からの「仮想〇〇AI」自動生成**
   - 一定数以上（例：10局以上）の棋譜を取り込んだ棋士を対象に、採用戦型・序盤定跡・攻守傾向を集計。
   - 専用定跡ブックと棋風パラメータ（`Aggressiveness`, `FuribishaBias`, `EdgeAttackBias` 等）を自動生成し、棋士図鑑からワンクリックで「仮想〇〇AI」と対局可能にする。
2. **棋樹（定跡ツリー）の未習熟・低勝率分岐の優先スパーリング**
   - ユーザーの棋樹データから「対局回数が少ない分岐」「勝率が低い分岐」を抽出し、重み付けした専用定跡ブックとしてエンジンに注入する。
3. **自身の成績・レーダー評価に基づくアダプティブ難易度調整**
   - 直近の AI 対局勝率や平均評価値ロスに応じて、`SkillLevel` / `EvalNoise` / `EntertainMargin` を自動調整し、常に「ちょうどいい接戦」を提供する。
4. **弱点局面（`WeaknessPosition`）からのリベンジ対局**
   - 過去の対局で悪手を指した局面（SFEN）を初期局面として `position sfen ...` で渡し、克服できたかを実戦形式で検証する。
5. **定跡ノート（`TacticsNote`）の実戦ドリルテスト**
   - 定跡ノートにまとめた対策手順・狙い筋を優先度最大の定跡ブックとして注入し、AI にその筋を強制的に指させて対応力をテストする。
6. **棋譜カテゴリ別トレンド定跡の自動生成＆プロファイル共有**:
   - 既存の棋譜自動分類（`KifuGameKind`：プロ / 女流 / アマ）を活用し、取り込んだ「プロ棋戦」「女流棋戦」「アマ大会」それぞれの棋譜群から実際の採用率どおりの序盤定跡ブックを自動生成し、`StyleArchetype` と組み合わせてリアルな対局相手を構築する。
   - `.kiju-profile.json` の GUI エディタおよびインポート／エクスポート機能を提供し、ユーザー同士でオリジナルAIプロファイルを共有できるようにする。

---

## 7. 開発ロードマップ

### Phase 1：MVP 縦切り（A ベースの盤面境界 ＋ オリジナル頭脳の完成とアプリ搭載）
1. `kiju-core` の構築（`Board` 抽象化境界 + 自前 `Move`/`ZobristHash` + `make_move`/`unmake_move` + PVS/静止探索/置換表 + 古典評価/棋風重み）。
2. `kiju-usi`（`.exe` ビルド）の作成と、ShogiGUI 等での単体動作確認。
3. `PlayMode`（`Entertain` 接待将棋 / `WorstMove` 最悪手）およびテキスト定跡読み込みの実装。
4. `kiju-wasm` のビルドと、`joseki-tree`（`shogiEngineBridge.ts` / `engineConfig.ts`）への統合、PC・スマホブラウザでの動作確認。
5. Phase 2 移行用の Perft・反則・駒落ちエッジケーステストスイートの整備。

### Phase 2：完全オリジナル化（自前 Bitboard / 合法手生成 B への換装）
1. `Board` 抽象化の裏側を 100% 自作の Bitboard・高速合法手生成・差分更新実装へ差し替え、外部将棋クレートへの依存を完全に撤廃。
2. Phase 1（A）を正解オラクルとした差分テスト（Perft・全エッジケース）による 100% 互換性・正当性検証。

### Phase 3：強さ強化（ウォーズ七段クラス）＆ 高度アプリ連携
1. 軽量 NNUE 評価関数の学習・組み込み（`EvalMode` による古典棋風モードとの切り替え対応）。
2. `info string` による評価内訳の可視化 UI 連携。
3. アプリ側データ連携の実装（棋士図鑑からの仮想AI生成、棋樹の未習熟分岐スパーリング、アダプティブ難易度、弱点局面リベンジ、定跡ノート実戦テスト）。
