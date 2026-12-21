// OAuth のスコープ（server/oauth/scope.ts）を、同意画面とプロフィールに出す言葉にする

export const SCOPE_LABELS: Record<string, string> = {
  "soko:read": "動画・プレイリスト・概要欄と、自分の未視聴の本数を読む",
  "soko:write": "自分の視聴記録を付ける・外す",
  "soko:admin":
    "同期するプレイリストの追加と、新着の取り込みの実行（全員のホームと通知に影響します）",
  offline_access: "ログインし直さずに使い続ける（最長 30 日）",
};

/** 同意画面で必ず許可するスコープ（外せない） */
export const REQUIRED_SCOPES = new Set(["soko:read", "offline_access"]);

/** 要求されていても、既定でチェックを外すスコープ（書き込み） */
export const WRITE_SCOPES = new Set(["soko:write", "soko:admin"]);

/** 画面に出すスコープ（知らないものは出さない） */
export const knownScopes = (scopes: string[]) =>
  scopes.filter((s) => s in SCOPE_LABELS);
