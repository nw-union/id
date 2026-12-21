// Composition Root。ドメインの …Usecase（MemberUsecase・EventUsecase）に、実際の adapter を組み込む。
// 作るのは軽いクロージャだけなので、ハンドラの中で毎回 container() を呼んでよい。
// auth.ts からも読み込まれるので（Void の CLI は拡張子なしの相対 import を解決できない）、相対 import には .ts を付けること
import { db } from "void/db";
import { env } from "void/env";
import { storage } from "void/storage";
import { newConnectionRepository } from "../adapter/drizzle/connection.ts";
import { newInviteRepository } from "../adapter/drizzle/invite.ts";
import { newOutboxRepository } from "../adapter/drizzle/outbox.ts";
import { newProfileRepository } from "../adapter/drizzle/profile.ts";
import {
  type EventSigningKey,
  newEventSender,
  parseEventSigningKey,
} from "../adapter/event/sender.ts";
import { newAvatarStorage } from "../adapter/r2/avatar.ts";
import { newSokoMigrationSource } from "../adapter/soko/migration.ts";
import { cryptoRandom, systemClock } from "../adapter/system.ts";
import { newEventUsecase } from "../domain/Event/usecase.ts";
import { newMemberUsecase } from "../domain/Member/usecase.ts";

// イベントの署名の鍵. 読むのに少し時間がかかる（JWK の thumbprint）ので、Worker のインスタンスごとに 1 回だけ読む
let signingKey: Promise<EventSigningKey | null> | undefined;
const eventSigningKey = () => {
  signingKey ??= parseEventSigningKey(env.EVENT_SIGNING_KEY);
  return signingKey;
};

export const container = () => ({
  // メンバー集約: 招待（Invite）と、プロフィール・ログイン（Profile）、外部のアプリ（MCP のクライアント）と自社のサービスへの許可
  memberUsecase: newMemberUsecase(
    newInviteRepository(db),
    newProfileRepository(db),
    newAvatarStorage(storage),
    newConnectionRepository(db),
    // soko からの移行（設定がなければ受け付けない）
    env.SOKO_MIGRATION_URL && env.SOKO_MIGRATION_TOKEN
      ? newSokoMigrationSource(env.SOKO_MIGRATION_URL, env.SOKO_MIGRATION_TOKEN)
      : null,
    systemClock,
    cryptoRandom,
  ),
  // イベント集約: 自社のサービス（soko など）に、退会などを知らせる（outbox と SET の送信）
  eventUsecase: newEventUsecase(
    newOutboxRepository(db),
    newEventSender(env.NET_ORIGIN?.replace(/\/+$/, ""), eventSigningKey),
    systemClock,
    cryptoRandom,
  ),
  // イベントの署名を確かめる公開鍵（/api/events/jwks で配る）。鍵がなければ空
  eventJwks: async () => {
    const key = await eventSigningKey();
    return { keys: key ? [key.publicJwk] : [] };
  },
});
