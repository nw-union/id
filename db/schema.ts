import { sql } from "void/db";
import { index, integer, sqliteTable, text } from "void/schema-d1";

// user・passkey・session・account・verification・jwks・oauth* は better-auth（auth.ts）が作る。ここには net 自身のテーブルだけを置く

// 招待。メンバーが発行し（1 人 3 回まで）、新規の人は「トークン」を入力して名前とパスキーを設定し、登録する。
// 名前は招待された人が登録時に決める。トークンそのものは保存せず、SHA-256 のハッシュだけを持つ
// （DB が見られても使えないように）。発行した本人にも、発行時に 1 回だけ表示する。
export const invites = sqliteTable("invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  // 発行したユーザーの ID（user.id）。管理者スクリプトで作った招待は空
  inviterUserId: text("inviter_user_id"),
  // この日時（UTC、"YYYY-MM-DD HH:MM:SS"）を過ぎると使えない。空なら無期限
  expiresAt: text("expires_at"),
  // 使われた日時。空でなければ使用済み（1 回だけ使える）
  usedAt: text("used_at"),
  // 使ったユーザーの ID（user.id）
  usedByUserId: text("used_by_user_id"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

// 引き継ぎリンク。soko から写したメンバー（scripts/import-from-soko.mjs）が、元のアカウント（同じユーザー ID）に入り、パスキーを作り直すためのもの。
// エンジニアが scripts/create-claim.mjs で作り、本人に渡す。開いてボタンを押すと、その人としてログインし（server/http/claim-plugin.ts）、/welcome でパスキーを作る。
// 招待と同じく、トークンは保存せず SHA-256 のハッシュだけを持つ。1 回だけ使え、パスキーをすでに持っている人には使えない
export const accountClaims = sqliteTable("account_claims", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  // 引き継ぐユーザーの ID（user.id）
  userId: text("user_id").notNull(),
  // この日時（UTC、"YYYY-MM-DD HH:MM:SS"）を過ぎると使えない
  expiresAt: text("expires_at").notNull(),
  // 使われた日時。空でなければ使用済み
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

// net から各サービス（soko など、net でログインする自社のサービス）に送るイベントの送信待ち（outbox）。
// 退会などのときに、送り先ごとに 1 行積み、送れたら消す。送れなければ next_attempt_at を延ばして、cron（crons/deliver-events.ts）が送り直す。
// 何度か送っても届かないものは dead_at を入れて残す（手で調べて送り直す）。設計は docs/design/split-from-soko.md の 5 章
export const eventOutbox = sqliteTable(
  "event_outbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // イベントの ID（SET の jti）。受け取る側は、これで重複を捨てる
    jti: text("jti").notNull().unique(),
    // イベントの種類（例: user.deleted）
    eventType: text("event_type").notNull(),
    // 対象のユーザーの ID（SET の sub）
    subject: text("subject").notNull(),
    // 送り先のクライアント ID（SET の aud）と、イベントを受ける URL（oauthClient.metadata の events_uri）
    audience: text("audience").notNull(),
    endpoint: text("endpoint").notNull(),
    // 送った回数と、次に送る日時（UTC、"YYYY-MM-DD HH:MM:SS"）
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: text("next_attempt_at").notNull(),
    // 最後に失敗した理由（調べる用）
    lastError: text("last_error"),
    // 諦めた日時。空でなければもう送らない
    deadAt: text("dead_at"),
    // イベントが起きた日時（SET の iat）
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [index("event_outbox_due_idx").on(table.nextAttemptAt)],
);
