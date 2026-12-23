import { stepAsync } from "@nw-union/nw-utils/lib/rslt";
import { sql } from "void/db";
import type { ProfileRepositoryPort } from "../../domain/Member/port.ts";
import { type Database, query } from "./util.ts";

export const newProfileRepository = (db: Database): ProfileRepositoryPort => ({
  countPasskeys: (user) =>
    stepAsync(
      query("countPasskeys", () =>
        db.all<{ count: number }>(
          sql`SELECT COUNT(*) AS count FROM passkey WHERE userId = ${user}`,
        ),
      ),
      (rows) => rows[0]?.count ?? 0,
    ),

  // 消せなかったときだけ、理由を調べる（表示のためだけなので、削除と別の文でよい）
  deletePasskeyUnlessLast: (user, passkey) =>
    query("deletePasskeyUnlessLast", async () => {
      const deleted = await db.all<{ id: string }>(sql`
        DELETE FROM passkey
        WHERE id = ${passkey} AND userId = ${user}
          AND (SELECT COUNT(*) FROM passkey WHERE userId = ${user}) > 1
        RETURNING id`);
      if (deleted.length > 0) return "deleted";
      const rest = await db.all<{ id: string }>(
        sql`SELECT id FROM passkey WHERE id = ${passkey} AND userId = ${user}`,
      );
      return rest.length > 0 ? "last" : "missing";
    }),

  readImage: (user) =>
    stepAsync(
      query("readImage", () =>
        db.all<{ image: string | null }>(
          sql`SELECT image FROM user WHERE id = ${user}`,
        ),
      ),
      (rows) => rows[0]?.image ?? null,
    ),

  // user テーブルは better-auth の管理で, createdAt・updatedAt はミリ秒の整数
  readProfile: (user) =>
    stepAsync(
      query("readProfile", () =>
        db.all<{
          name: string;
          color: string | null;
          image: string | null;
          createdAt: number;
        }>(
          sql`SELECT name, color, image, createdAt FROM user WHERE id = ${user}`,
        ),
      ),
      (rows) => {
        const row = rows[0];
        return row
          ? {
              type: "Profile" as const,
              id: user,
              name: row.name,
              color: row.color,
              image: row.image,
              joinedAt: new Date(row.createdAt),
            }
          : null;
      },
    ),

  // undefined の項目は今の値のまま。color の null はイメージカラーを外す
  updateProfile: (user, { name, color }, now) =>
    stepAsync(
      query("updateProfile", () =>
        db.run(
          sql`UPDATE user SET
            name = ${name === undefined ? sql`name` : name},
            color = ${color === undefined ? sql`color` : color},
            updatedAt = ${now.getTime()}
          WHERE id = ${user}`,
        ),
      ),
      () => undefined,
    ),

  // user テーブルは better-auth の管理で, updatedAt はミリ秒の整数
  updateImage: (user, image, now) =>
    stepAsync(
      query("updateImage", () =>
        db.run(
          sql`UPDATE user SET image = ${image}, updatedAt = ${now.getTime()} WHERE id = ${user}`,
        ),
      ),
      () => undefined,
    ),

  deleteUserData: (user) =>
    // 使用済みの招待の記録は残す（誰が誰を招いたかの記録）
    stepAsync(
      query("deleteUserData", () =>
        db.run(
          sql`DELETE FROM invites WHERE inviter_user_id = ${user} AND used_at IS NULL`,
        ),
      ),
      () => undefined,
    ),
});
