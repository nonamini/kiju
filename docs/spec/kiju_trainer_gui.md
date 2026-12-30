# 電脳棋樹・零式 学習専用ローカル GUI ツール仕様 (`tools/kiju-trainer`)

## 1. 目的と構成
ネイティブバイナリ (`DennoKiju-Type0.exe --selfplay-loop`) をローカル PC 上で高速に実行しつつ、パラメータ設定・進捗監視・勝率/MSE 推移の可視化・生成モデル (`.kiju-nnue`) のダウンロードをブラウザ上で行える独立ローカル Web GUI。

- **起動コマンド**: `npm run kiju:trainer` (`node tools/kiju-trainer/server.mjs`)
  - Windows では `tools/kiju-trainer/launch-trainer.bat` をダブルクリックするだけでサーバー起動とブラウザ自動オープンが可能。
- **URL**: `http://127.0.0.1:5180`（環境変数 `PORT` で変更可能）
- **依存**: Node.js 標準モジュールのみ（外部 npm パッケージ・CDN 不要）
- **モデル保存先**: `tools/kiju-trainer/models/*.kiju-nnue`（Git 管理外）

## 2. API エンドポイント
| Method | Path | 説明 |
| :--- | :--- | :--- |
| `GET` | `/` | ダッシュボード HTML (`tools/kiju-trainer/index.html`) を返却 |
| `GET` | `/api/status` | 実行状態 (`running`, `exeExists`, `config`, `history`, `logs`) を JSON で返却 |
| `GET` | `/api/events` | SSE ストリーム (`status`, `log`, `gen`, `done`) |
| `POST` | `/api/start` | `{ generations, games, evalGames, depth, threshold, outName }` を受け取り `--selfplay-loop` を起動 |
| `POST` | `/api/stop` | 実行中の学習プロセスを停止 |
| `GET` | `/api/models` | `tools/kiju-trainer/models/` 内の `.kiju-nnue` 一覧を返却 |
| `GET` | `/api/models/:name` | 指定された `.kiju-nnue` バイナリをダウンロード |
