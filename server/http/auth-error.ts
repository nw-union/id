// WorkFlow の Result を better-auth のエラーにする（auth.ts と、better-auth のプラグイン（server/http/migration-plugin.ts）で使う）。
// auth.ts から読み込まれるので、相対 import には .ts を付けること
import { match, P } from "@nw-union/nw-utils/lib/match";
import type { ResultAsync } from "@nw-union/nw-utils/lib/rslt";
import { APIError } from "better-auth/api";
import type { AppError } from "../../domain/shared/error.ts";
import { log } from "../log/log.ts";
import { logAppError } from "../log/logger.ts";

// 入力の誤り・権限の不足・見つからないものは、理由をそのまま返す。内部のエラーはログにだけ残す
export const toAPIError = (e: AppError) =>
  match(e)
    .with(
      { type: "ValidationError" },
      (e) =>
        new APIError("BAD_REQUEST", {
          message: Object.values(e.issues)[0]?.[0] ?? e.message,
        }),
    )
    .with(
      { type: "ForbiddenError" },
      (e) => new APIError("FORBIDDEN", { message: e.message, code: e.code }),
    )
    .with(
      { type: "NotFoundError" },
      (e) => new APIError("NOT_FOUND", { message: e.message }),
    )
    .with(P._, (e) => {
      logAppError(log(), e);
      return new Error(`${e.type}: ${e.message}`, {
        cause: "cause" in e ? e.cause : undefined,
      });
    })
    .exhaustive();

// WorkFlow の成功値を取り出す. 失敗なら better-auth のエラーにして throw する
export const valueOrThrowAPIError = async <T>(
  r: ResultAsync<T, AppError>,
): Promise<T> =>
  match(await r)
    .ok((value) => value)
    .err((e) => {
      throw toAPIError(e);
    })
    .exhaustive();
