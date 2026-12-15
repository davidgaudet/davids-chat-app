import type {
  ErrorResponse,
  JoinResponse,
  MessagePage,
  PostMessageResponse,
  UsersResponse,
} from "@chat/shared";

/**
 * Typed wrappers for the HTTP API. Every failure becomes an ApiError whose
 * message can be shown to the user as it is.
 */
export class ApiError extends Error {
  name = "ApiError";
  /** HTTP status, or 0 if the server couldn't be reached at all. */
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const serverMessage = (data as ErrorResponse | null)?.error;
    // A 5xx without our JSON error body came from a proxy in front of the
    // server, which usually means the server is restarting.
    const fallback =
      res.status >= 500
        ? "The server isn't responding right now. Please try again in a moment."
        : `Request failed (${res.status}).`;
    throw new ApiError(res.status, serverMessage ?? fallback);
  }
  return data as T;
}

export const api = {
  join: (name: string) => request<JoinResponse>("POST", "/api/join", { name }),

  listUsers: () => request<UsersResponse>("GET", "/api/users"),

  getMessages(query: { before?: number; after?: number; limit?: number } = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const search = params.size > 0 ? `?${params}` : "";
    return request<MessagePage>("GET", `/api/messages${search}`);
  },

  postMessage: (userId: number, body: string) =>
    request<PostMessageResponse>("POST", "/api/messages", { userId, body }),
};
