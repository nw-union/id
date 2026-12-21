import { defineHandler } from "void";
import { container } from "../../../server/container.ts";
import {
  toAccountProfile,
  withAccountUser,
} from "../../../server/http/account-api.ts";
import { respond } from "../../../server/http/error.ts";

// 名前・イメージカラーを変える（{ name?, color? }。color の null は色を外す）。変えた後のプロフィールを返す。
// net のトップの ACCOUNT のポップアップからも（ログイン中のセッションで）使う
export const PATCH = defineHandler((c) =>
  withAccountUser(
    c,
    async (userId) => {
      const body = (await c.req.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (typeof body !== "object" || body === null || Array.isArray(body))
        return c.json(
          {
            error: "invalid_request",
            message: "JSON のオブジェクトを送ってください",
          },
          400,
        );
      return respond(
        c,
        container().memberUsecase.updateProfile({
          userId,
          ...("name" in body && { name: body.name }),
          ...("color" in body && { color: body.color }),
        }),
        (evt) =>
          c.json(toAccountProfile(new URL(c.req.url).origin, evt.profile)),
      );
    },
    { allowSession: true },
  ),
);
