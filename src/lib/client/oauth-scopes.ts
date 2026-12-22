// OAuth のスコープ（server/oauth/scope.ts）を、同意画面とプロフィールに出す言葉にする

export const SCOPE_LABELS: Record<string, string> = {
  "soko:read": "動画・プレイリスト・概要欄と、自分の未視聴の本数を読む",
  "soko:write": "自分の視聴記録を付ける・外す",
  "soko:admin":
    "同期するプレイリストの追加と、新着の取り込みの実行（全員のホームと通知に影響します）",
  "workflowz:read": "WorkFlowz の日記・ノード・タグを読む",
  "workflowz:write":
    "WorkFlowz の日記に書き足す・ノードを作る・書き換える・完了にする・コメントする（消す・動かすはできません）",
  offline_access: "ログインし直さずに使い続ける（最長 30 日）",
};

/** MCP のサービス。read のスコープがあれば、そのサービスを使う許可を求めている */
export const MCP_SERVICES: { name: string; read: string }[] = [
  { name: "Soko", read: "soko:read" },
  { name: "WorkFlowz", read: "workflowz:read" },
];

/** 同意画面で必ず許可するスコープ（外せない） */
export const REQUIRED_SCOPES = new Set([
  ...MCP_SERVICES.map((s) => s.read),
  "offline_access",
]);

/** 要求されていても、既定でチェックを外すスコープ（書き込み） */
export const WRITE_SCOPES = new Set([
  "soko:write",
  "soko:admin",
  "workflowz:write",
]);

/** 画面に出すスコープ（知らないものは出さない） */
export const knownScopes = (scopes: string[]) =>
  scopes.filter((s) => s in SCOPE_LABELS);

/** スコープから、使う許可の対象になっているサービスの名前（どれの read も無ければ空） */
export const requestedServices = (scopes: string[]) =>
  MCP_SERVICES.filter((s) => scopes.includes(s.read)).map((s) => s.name);

/** 接続中のアプリの表示名。使えるサービスを添える（例: Claude (Soko)） */
export const connectedAppLabel = (app: {
  name: string | null;
  scopes: string[];
}) => {
  const name = app.name ?? "名前のないアプリ";
  const services = requestedServices(app.scopes);
  return services.length === 0 ? name : `${name} (${services.join("・")})`;
};
