// Value Object。複数のコンテキストで使うものだけをここに置く（1 つのコンテキストでしか使わないものは、そのコンテキストの vo.ts に置く）。
//
// domain/ の中の相対 import は、必ず拡張子（.ts）を付けること。
// auth.ts は Void の CLI からも読み込まれ、そこでは拡張子なしの相対 import を解決できない。
// domain/ は auth.ts から import されるので、その先もすべて拡張子付きにする必要がある

import { match } from "@nw-union/nw-utils/lib/match";
import { ok, type Result } from "@nw-union/nw-utils/lib/rslt";
import { type InferVo, newVo, type Parser, v } from "@nw-union/nw-utils/lib/vo";
import type { ValidationError } from "./error.ts";

// VO を作る関数は lib/vo の newVo を使う (失敗は lib/err の ValidationError).
// エラーのフィールド名を変えるときは rslt.mapErr(withName("name")) を使う

/**
 * 内部で作った値を VO にする. 検証に通らなければ例外 (プログラムの誤り)
 */
export const mustVo = <T>(r: Result<T, ValidationError>): T =>
  match(r)
    .ok((value) => value)
    .err((e) => {
      // details には入力値が入る (招待トークンなどのことがある) ので, message だけにする
      throw new Error(e.message);
    })
    .exhaustive();

// ----------------------------------------------------------------------------
// lib/vo にないパーサー
// ----------------------------------------------------------------------------
/**
 * 前後の空白を除く (valibot の v.trim と同じ)
 */
export const trim: Parser<string, string> = (input) => ok(input.trim());

/**
 * 何でも Number() で数値にする (valibot の v.transform(Number) と同じ). 後ろに v.number を置いて NaN を弾く
 */
export const toNumber: Parser<unknown, number> = (input) => ok(Number(input));

// ----------------------------------------------------------------------------

/**
 * UserId ユーザーの ID (better-auth の user.id)
 *
 * 形式は better-auth が決めるので, 空でない文字列であることだけを確かめる
 */
export const newUserId = newVo("UserId", v.chain(v.string, v.minLength(1)));
export type UserId = InferVo<typeof newUserId>;
