import type { ApiErrorBody } from "@/types/api";

/**
 * Base class for all expected, application-level errors.
 * API routes catch these and convert them to a consistent JSON response.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode: number = 500,
    code: string = "INTERNAL_ERROR",
    details?: unknown
  ) {
    super(message);
    // Keep `instanceof` working when compiled to older targets.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    if (typeof Error.captureStackTrace === "function") {
      Error.captureStackTrace(this, new.target);
    }
  }

  /** Client-safe representation matching the `ApiFailure.error` contract. */
  toBody(): ApiErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}

/** 401 - missing, invalid, or expired agent session. */
export class UnauthorizedError extends AppError {
  constructor(message: string = "Authentication required") {
    super(message, 401, "UNAUTHORIZED");
  }
}

/** 404 - the requested resource does not exist. */
export class NotFoundError extends AppError {
  constructor(message: string = "Resource not found") {
    super(message, 404, "NOT_FOUND");
  }
}

/** 400 - request body, params, or business rules failed validation. */
export class ValidationError extends AppError {
  constructor(message: string = "Invalid request", details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

export interface MetaApiErrorOptions {
  /** HTTP status returned by Meta's Graph API, if any. */
  httpStatus?: number;
  /** Meta error code, e.g. 131031 (account locked / business verification) or 131047 (re-engagement window). */
  metaCode?: number;
  metaSubcode?: number;
  /** Meta's fbtrace_id, useful when contacting Meta support. */
  fbtraceId?: string;
}

/** 502 - the WhatsApp Cloud API / Graph API rejected or failed a request. */
export class MetaApiError extends AppError {
  public readonly httpStatus?: number;
  public readonly metaCode?: number;
  public readonly metaSubcode?: number;
  public readonly fbtraceId?: string;

  constructor(message: string = "WhatsApp Cloud API request failed", options: MetaApiErrorOptions = {}) {
    super(message, 502, "META_API_ERROR", {
      httpStatus: options.httpStatus,
      metaCode: options.metaCode,
      metaSubcode: options.metaSubcode,
      fbtraceId: options.fbtraceId,
    });
    this.httpStatus = options.httpStatus;
    this.metaCode = options.metaCode;
    this.metaSubcode = options.metaSubcode;
    this.fbtraceId = options.fbtraceId;
  }
}

/** Type guard usable in route-level catch blocks. */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}