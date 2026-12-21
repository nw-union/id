/**
 * アプリケーションエラー
 *
 * `@nw-union/nw-utils/lib/err` のエラー (標準の Error を継承し, 種類を文字列リテラルの `type` で持つ) を使う.
 * ValidationError・NotFoundError は lib/err のものをそのまま使い, ほかは `BaseError` を継承して足す.
 * 判別共用体なので `match(e).with({ type: ... }).exhaustive()` で網羅的に分岐できる.
 * Error なのでスタックトレースと cause (元のエラー) を持つ.
 *
 * 新しいエラーを足すときは, `type` をフィールドではなく文字列リテラルを返すゲッターにする
 * (スタックトレースは super() の中で作られ, そのとき name = type を読むため).
 * パラメータプロパティは使えない (erasableSyntaxOnly) ので, フィールドはコンストラクタで入れる.
 */
import {
  BaseError,
  mergeValidationError,
  NotFoundError,
  ValidationError,
} from "@nw-union/nw-utils/lib/err";

export { mergeValidationError, NotFoundError, ValidationError };

export type AppError =
  | ValidationError
  | NotFoundError
  | ForbiddenError
  | ConflictError
  | DatabaseError
  | StorageError
  | ExternalError;

/**
 * 権限が足りない時のエラー (ログインし直したばかりのセッションが必要な操作, など)
 *
 * code は画面が分岐に使う識別子 (例: SESSION_NOT_FRESH)
 */
export class ForbiddenError extends BaseError {
  get type() {
    return "ForbiddenError" as const;
  }
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

/**
 * 今の状態では受け付けられない時のエラー (招待の発行上限に達している, など)
 *
 * message はそのまま画面に出してよい文言にする
 */
export class ConflictError extends BaseError {
  get type() {
    return "ConflictError" as const;
  }
}

/**
 * データベース関連の致命的なエラー
 */
export class DatabaseError extends BaseError {
  get type() {
    return "DatabaseError" as const;
  }
}

/**
 * ストレージ (R2) 関連の致命的なエラー
 */
export class StorageError extends BaseError {
  get type() {
    return "StorageError" as const;
  }
}

/**
 * 外部のサービス (soko など, ほかのサービスの API) 関連のエラー
 */
export class ExternalError extends BaseError {
  get type() {
    return "ExternalError" as const;
  }
}

/**
 * 内部のエラー (DB・ストレージ・外部サービス) かどうか. 内容は画面に出さず, ログにだけ残す
 */
export const isInternalError = (
  e: AppError,
): e is DatabaseError | StorageError | ExternalError =>
  e.type === "DatabaseError" ||
  e.type === "StorageError" ||
  e.type === "ExternalError";

// ----------------------------------------------------------------------------
// Constructor
// ----------------------------------------------------------------------------
/**
 * 入力の誤り. message は画面にそのまま出してよい文言にする
 *
 * details は lib/vo の newVo と同じ `フィールド名: 文言` の形
 */
export const newValidationErrorWithMessage = (
  name: string,
  message: string,
): ValidationError =>
  new ValidationError(`${name} is invalid`, [`${name}: ${message}`]);

/**
 * 画面に出す文言. 最初の details の文言 (`フィールド名: ` を除いたもの). details がなければ message
 */
export const firstDetail = (e: ValidationError): string => {
  const detail = e.details[0];
  if (detail === undefined) return e.message;
  const i = detail.indexOf(": ");
  return i === -1 ? detail : detail.slice(i + 2);
};

export const newNotFoundError = (message: string): NotFoundError =>
  new NotFoundError(message);

export const newForbiddenError = (
  message: string,
  code?: string,
): ForbiddenError => new ForbiddenError(message, code);

export const newConflictError = (message: string): ConflictError =>
  new ConflictError(message);

export const newDatabaseError = (
  message: string,
  cause?: unknown,
): DatabaseError => new DatabaseError(message, [], cause);

export const newStorageError = (
  message: string,
  cause?: unknown,
): StorageError => new StorageError(message, [], cause);

export const newExternalError = (
  message: string,
  cause?: unknown,
): ExternalError => new ExternalError(message, [], cause);
