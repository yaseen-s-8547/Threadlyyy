import type {
  AgentDTO,
  ApiResponse,
  ConversationDTO,
  ConversationStatus,
  CreateConversationRequest,
  CreateConversationResponse,
  MessageDTO,
  PaginatedResult,
  SendMessageRequest,
} from "@/types/api";

/** Thrown for every failed API call, with the server's error code when there is one. */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    Object.setPrototypeOf(this, ApiClientError.prototype);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

/** True when the session is missing or expired, so the UI should show the login screen. */
export function isUnauthorizedError(error: unknown): boolean {
  return isApiClientError(error) && error.status === 401;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new ApiClientError("Cannot reach the server. Check your connection and try again.", 0, "NETWORK_ERROR");
  }

  let body: ApiResponse<T> | null = null;
  try {
    body = (await response.json()) as ApiResponse<T>;
  } catch {
    body = null;
  }

  if (!body || typeof body !== "object" || !("ok" in body)) {
    throw new ApiClientError(`Unexpected server response (${response.status})`, response.status, "BAD_RESPONSE");
  }
  if (!body.ok) {
    throw new ApiClientError(body.error.message, response.status, body.error.code, body.error.details);
  }
  return body.data;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/* ----------------------------------- Auth ----------------------------------- */

export function login(email: string, password: string): Promise<AgentDTO> {
  return request<AgentDTO>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function logout(): Promise<null> {
  return request<null>("/api/auth/logout", { method: "POST" });
}

/** Returns the logged-in agent, or null when there is no valid session (instead of throwing a 401). */
export async function getCurrentAgent(): Promise<AgentDTO | null> {
  try {
    return await request<AgentDTO>("/api/auth/me");
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return null;
    }
    throw error;
  }
}

/* ------------------------------- Conversations ------------------------------- */

export interface ListConversationsParams {
  status?: "active" | "all" | ConversationStatus;
  assignedTo?: "me" | "unassigned" | string;
  unread?: boolean;
  search?: string;
  sort?: "recent" | "unread" | "oldest";
  limit?: number;
}

export function listConversations(params: ListConversationsParams = {}): Promise<ConversationDTO[]> {
  return request<ConversationDTO[]>(
    `/api/conversations${buildQuery({
      status: params.status,
      assignedTo: params.assignedTo,
      unread: params.unread ? true : undefined,
      search: params.search?.trim(),
      sort: params.sort,
      limit: params.limit,
    })}`
  );
}

export interface GetMessagesParams {
  limit?: number;
  /** `nextCursor` from the previous page, to load older messages. */
  cursor?: string | null;
}

/** Newest-first page of messages. Reverse the items for display. */
export function getMessages(
  conversationId: string,
  params: GetMessagesParams = {}
): Promise<PaginatedResult<MessageDTO>> {
  return request<PaginatedResult<MessageDTO>>(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages${buildQuery({
      limit: params.limit,
      cursor: params.cursor,
    })}`
  );
}

export function markConversationRead(conversationId: string): Promise<ConversationDTO> {
  return request<ConversationDTO>(`/api/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
  });
}


/** Starts a new chat (or re-engages an expired one) by sending an approved template. */
export function createConversation(payload: CreateConversationRequest): Promise<CreateConversationResponse> {
  return request<CreateConversationResponse>("/api/conversations/new", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* --------------------------------- Messages --------------------------------- */

export function sendMessage(payload: SendMessageRequest): Promise<MessageDTO> {
  return request<MessageDTO>("/api/messages/send", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}