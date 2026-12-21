import { defineHandler } from "void";
import { container } from "../../../server/container.ts";
import {
  toAccountProfile,
  withAccountUser,
} from "../../../server/http/account-api.ts";
import { respond } from "../../../server/http/error.ts";

// 自分のプロフィール（名前・イメージカラー・アイコンの URL・登録日時）
export const GET = defineHandler((c) =>
  withAccountUser(c, (userId) =>
    respond(c, container().memberUsecase.getProfile({ userId }), (p) =>
      c.json(toAccountProfile(new URL(c.req.url).origin, p)),
    ),
  ),
);
