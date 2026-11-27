import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import {
  clearTokens,
  getRefreshToken,
  getToken,
  setRefreshToken,
  setToken,
} from '../auth/tokenStore';
import { toast } from '../components/ui/toast';
import type { components } from './schema';

/** Generated OpenAPI schema types — single source of truth for the API contract. */
type Schemas = components['schemas'];

/**
 * Typed error raised for every failed API call.
 * Mirrors the backend error envelope: {code, message, request_id, retry_after}.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly requestId: string | null;
  readonly retryAfter: number | null;
  /** The envelope's optional `details` (e.g. `{ detail: string }`). */
  readonly details: unknown;

  constructor(opts: {
    message: string;
    code?: string;
    status?: number | null;
    requestId?: string | null;
    retryAfter?: number | null;
    details?: unknown;
  }) {
    super(opts.message);
    this.name = 'ApiError';
    this.code = opts.code ?? 'UNKNOWN_ERROR';
    this.status = opts.status ?? null;
    this.requestId = opts.requestId ?? null;
    this.retryAfter = opts.retryAfter ?? null;
    this.details = opts.details;
  }
}

// Query types.
// `is_correction` lets the client force correction handling on a turn; it is
// also auto-detected server-side. The intersection keeps this typed even before
// `npm run gen:api` regenerates schema.d.ts with the new optional field.
export type QueryRequest = Schemas['QueryRequest'] & { is_correction?: boolean };

// Includes the trust fields: `answer` (plain-English answer from the rows),
// `assumptions`, and the evidence-based `confidence` + `confidence_reasons`.
export type QueryResponse = Schemas['QueryResponse'];
export type ConfidenceLevel = NonNullable<QueryResponse['confidence']>;

/**
 * Pipeline stages streamed over SSE. Mirrors the backend `PipelineStage`
 * union in `core/models/query.py` — keep both in sync.
 */
export type PipelineStage =
  | 'initializing'
  | 'retrieving_schema'
  | 'schema_retrieved'
  | 'generating_sql'
  | 'sql_generated'
  | 'validating_sql'
  | 'executing_sql';

/** A single Server-Sent Event frame from POST /query/stream. */
export interface PipelineStageEvent {
  status: 'started' | 'progress' | 'complete' | 'error';
  stage?: PipelineStage;
  tables?: string[];
  sql?: string;
  cached?: boolean;
  data?: QueryResponse;
  response_time_ms?: number;
  error?: string;
  type?: string;
}

export type ExplainResponse = Schemas['ExplainResponse'];

export type SuggestionRequest = Schemas['SuggestionRequest'];

export type SuggestionResponse = Schemas['SuggestionResponse'];

export type ExecuteRequest = Schemas['ExecuteRequest'];

export type ExecuteResponse = Schemas['ExecuteResponse'];

// Schema types
export type IngestResponse = Schemas['IngestResponse'];

export type SchemaStatusResponse = Schemas['SchemaStatusResponse'];

export type SchemaRefreshResponse = Schemas['SchemaRefreshResponse'];

// Schema catalog (per-user Schema page read model)
export type CatalogColumn = Schemas['CatalogColumn'];

export type CatalogTable = Schemas['CatalogTable'];

export type SchemaTablesResponse = Schemas['SchemaTablesResponse'];

export type SchemaSyncResponse = Schemas['SyncResponse'];

// RAG-powered explanation for a clicked table/column
export type SchemaExplanation = Schemas['SchemaExplanation'];

// Config types
export interface LLMConfig {
  provider: string;
  model: string;
  available_providers: string[];
}

export interface ModelsMap {
  [provider: string]: string[];
}

export interface UpdateLLMRequest {
  provider: string;
  model: string;
}

export interface UpdateLLMResponse {
  provider: string;
  model: string;
  message: string;
}

export interface DatabaseConfig {
  database_url: string;
  available_databases?: Record<string, string>;
}

export interface UpdateDatabaseRequest {
  database_url: string;
}

export interface UpdateDatabaseResponse {
  database_url: string;
  message: string;
}

// Multiple database connections per user (BYOD), including ones shared with
// the user through a workspace (`access` = their role there, not "owner").
export type Connection = Schemas['ConnectionOut'];
export type ConnectionCreate = Schemas['ConnectionCreate'];
export type ConnectionUpdate = Schemas['ConnectionUpdate'];
export type ConnectionPolicyUpdate = Schemas['ConnectionPolicyUpdate'];

// Teams
export type Workspace = Schemas['WorkspaceOut'];
export type WorkspaceDetail = Schemas['WorkspaceDetailOut'];
export type WorkspaceMember = Schemas['MemberOut'];
export type WorkspaceRole = 'admin' | 'editor' | 'member';
export type WorkspaceGlossaryEntry = Schemas['WorkspaceGlossaryOut'];
export type WorkspaceInvitation = Schemas['InvitationOut'];
export type DirectoryUser = Schemas['DirectoryUserOut'];

// Platform admin
export type AdminUser = Schemas['AdminUserOut'];
export type AdminUserList = Schemas['AdminUserList'];
export type AdminUserDetail = Schemas['AdminUserDetailOut'];
export type AdminChat = Schemas['AdminChatOut'];
export type AdminAccount = Schemas['AdminAccountOut'];
export type AdminSetupStatus = Schemas['AdminSetupStatus'];
export type ReactivationRequest = Schemas['ReactivationRequestOut'];
export type ReactivationRequestList = Schemas['ReactivationRequestList'];
export type ReactivationStatusFilter = 'pending' | 'approved' | 'rejected' | 'all';
export type AuditEvent = Schemas['AuditEventOut'];
export type AuditEventList = Schemas['AuditEventList'];
export type DailyLimit = Schemas['DailyLimitOut'];

// Phase 3 RAG quality configuration (runtime-adjustable feature flags)
export type RagConfig = Schemas['RagConfigResponse'];
export type RagConfigUpdate = Schemas['RagConfigUpdate'];

// History types
export interface HistoryEntry {
  id: number;
  timestamp: string;
  query_response: QueryResponse;
}

export type HistoryListResponse = Schemas['HistoryListResponse'];

// Session types
export interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface SessionDetail {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: {
    id: number;
    question: string;
    timestamp: string;
    response: QueryResponse;
  }[];
}

export type SessionListResponse = Schemas['SessionListResponse'];

// Create axios instance
const apiClient = axios.create({
  baseURL: `${import.meta.env.VITE_API_BASE_URL ?? ''}/api/v1`,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach JWT token (in-memory) to every request
apiClient.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers = config.headers ?? {};
    config.headers['Authorization'] = `Bearer ${token}`;
  }
  return config;
});

/**
 * When the server rejects our token (401) and it can't be refreshed, the stored
 * session is stale or revoked. Clear it and send the user back to the login
 * screen so a fresh, valid token can be minted — rather than surfacing a
 * confusing error.
 */
export const forceReauth = (): void => {
  try {
    localStorage.removeItem('nl2sql_user');
    clearTokens();
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/auth')) {
    window.location.assign('/auth');
  }
};

/**
 * Single-flight refresh: concurrent 401s share one in-flight refresh request so
 * we mint exactly one new token pair. Resolves to the new access token, or null
 * when refresh is impossible (no refresh token) or rejected (expired/revoked).
 */
let refreshPromise: Promise<string | null> | null = null;

const performTokenRefresh = async (): Promise<string | null> => {
  const refresh = getRefreshToken();
  if (!refresh) return null;
  try {
    // Use a bare axios call (not apiClient) so this request bypasses the
    // interceptors below and can never recurse into another refresh attempt.
    const { data } = await axios.post(
      `${apiClient.defaults.baseURL}/auth/refresh`,
      { refresh_token: refresh },
      { headers: { 'Content-Type': 'application/json' } },
    );
    const accessToken: string = data.access_token;
    setToken(accessToken);
    setRefreshToken(data.refresh_token);
    // Keep the shared axios default header (used by AuthContext's raw calls) fresh.
    axios.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
    return accessToken;
  } catch {
    return null;
  }
};

const refreshAccessToken = (): Promise<string | null> => {
  refreshPromise = refreshPromise ?? performTokenRefresh();
  const p = refreshPromise;
  // Reset the shared slot once this attempt settles so the next 401 can retry.
  void p.finally(() => {
    if (refreshPromise === p) refreshPromise = null;
  });
  return p;
};

/** Extract the human-readable message from a backend error payload. */
const extractErrorMessage = (data: any, status: number): string => {
  if (data) {
    // FastAPI ValidationError returns detail as an array of objects
    if (Array.isArray(data.detail)) {
      return data.detail.map((err: any) => err.msg || JSON.stringify(err)).join(', ');
    }
    if (typeof data.detail === 'string') return data.detail;
    if (typeof data.message === 'string') return data.message;
  }
  return `Error: ${status}`;
};

/** Map an axios failure to a typed ApiError carrying the backend envelope. */
const toApiError = (error: AxiosError<any>): ApiError => {
  const status = error.response?.status ?? null;
  const data = error.response?.data;
  const headers = error.response?.headers as Record<string, string> | undefined;
  const retryAfterHeader = headers?.['retry-after'];

  return new ApiError({
    message: error.response
      ? extractErrorMessage(data, error.response.status)
      : error.message || 'Network error occurred',
    code: data?.code ?? (status ? `HTTP_${status}` : 'NETWORK_ERROR'),
    status,
    requestId: data?.request_id ?? headers?.['x-request-id'] ?? null,
    retryAfter:
      data?.retry_after ?? (retryAfterHeader ? parseInt(retryAfterHeader, 10) : null),
    details: data?.details,
  });
};

/** Show a central toast for an ApiError (skips 401 — handled by re-auth redirect). */
const notifyApiError = (err: ApiError): void => {
  if (err.status === 401) return;
  // A used-up daily allowance is not "slow down": its retry-after is hours.
  const title =
    err.status === 429 && err.code !== 'DAILY_LIMIT_REACHED'
      ? `Slow down — rate limit hit${err.retryAfter ? `, retry in ${err.retryAfter}s` : ''}`
      : err.message;
  toast({
    title,
    description: err.requestId ? `Reference: ${err.requestId}` : undefined,
    variant: 'error',
  });
};

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (axios.isAxiosError(error)) {
      const original = error.config as
        | (InternalAxiosRequestConfig & { _retry?: boolean })
        | undefined;
      const status = error.response?.status;

      // On a 401, transparently refresh the access token once and retry the
      // original request. Never retry the refresh call itself, and never loop.
      const isAuthEndpoint =
        original?.url?.includes('/auth/refresh') ||
        original?.url?.includes('/auth/login');
      if (status === 401 && original && !original._retry && !isAuthEndpoint) {
        original._retry = true;
        const newToken = await refreshAccessToken();
        if (newToken) {
          original.headers = original.headers ?? {};
          original.headers['Authorization'] = `Bearer ${newToken}`;
          return apiClient(original);
        }
        forceReauth();
        return Promise.reject(toApiError(error));
      }

      if (status === 401) {
        forceReauth();
        return Promise.reject(toApiError(error));
      }

      const apiError = toApiError(error);
      // Auth pages render their own 429 countdown — skip the duplicate toast.
      const authRateLimited = status === 429 && Boolean(original?.url?.includes('/auth/'));
      if (!authRateLimited) notifyApiError(apiError);
      return Promise.reject(apiError);
    }
    return Promise.reject(error);
  },
);

/**
 * Normalise any thrown value into an ApiError — covers both the apiClient
 * interceptor (already an ApiError) and raw `axios` calls (e.g. AuthContext),
 * so callers can read `message`, `status` and `retryAfter` uniformly.
 */
export const parseApiError = (error: unknown, fallback = 'Something went wrong. Please try again.'): ApiError => {
  if (error instanceof ApiError) return error;
  if (axios.isAxiosError(error)) return toApiError(error);
  return new ApiError({ message: error instanceof Error && error.message ? error.message : fallback });
};

// Error handler helper — accepts both ApiError (from the interceptor) and raw
// axios/unknown errors (e.g. from fetch-based streaming).
export const handleApiError = (error: unknown): string => {
  if (error instanceof ApiError) {
    return error.requestId ? `${error.message} (Ref: ${error.requestId})` : error.message;
  }

  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError<{ detail?: any; message?: string }>;
    if (axiosError.response?.data) {
      return extractErrorMessage(axiosError.response.data, axiosError.response.status);
    }
    return axiosError.message || 'Network error occurred';
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'An unexpected error occurred';
};

// API functions
export const forgotPassword = async (email: string): Promise<{ message: string }> => {
  const response = await apiClient.post<{ message: string }>('/auth/forgot-password', { email });
  return response.data;
};

export const resetPassword = async (email: string, otp_code: string, new_password: string): Promise<any> => {
  const response = await apiClient.post('/auth/reset-password', { email, otp_code, new_password });
  return response.data;
};

export const postQuery = async (req: QueryRequest): Promise<QueryResponse> => {
  const response = await apiClient.post<QueryResponse>('/query', req);
  return response.data;
};

export const streamQuery = async (
  req: QueryRequest,
  onChunk: (chunk: any) => void,
  signal?: AbortSignal
): Promise<void> => {
  const token = getToken();
  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const response = await fetch('/api/v1/query/stream', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(req),
    signal,
  });

  if (!response.ok) {
    if (response.status === 401) {
      forceReauth();
    }
    let errorData = {};
    try {
      errorData = await response.json();
    } catch (e) {
      // Ignored
    }
    // Format error to match AxiosError structure expected by handleApiError
    throw { response: { status: response.status, data: errorData }, isAxiosError: true };
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('No readable stream available');

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      
      // Keep the last incomplete line in the buffer
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.trim() === '') continue;
        if (line.startsWith('data: ')) {
          const dataStr = line.substring(6).trim();
          if (dataStr === '[DONE]') continue;
          
          let data;
          try {
            data = JSON.parse(dataStr);
          } catch (e) {
            console.error('Failed to parse stream chunk:', e, dataStr);
            continue;
          }
          onChunk(data);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
};

export const explainSQL = async (sql: string): Promise<ExplainResponse> => {
  const response = await apiClient.post<ExplainResponse>('/query/explain', { sql });
  return response.data;
};

export const getSuggestions = async (req: SuggestionRequest): Promise<SuggestionResponse> => {
  const response = await apiClient.post<SuggestionResponse>('/query/suggestions', req);
  return response.data;
};

export const executeSQL = async (req: ExecuteRequest): Promise<ExecuteResponse> => {
  const response = await apiClient.post<ExecuteResponse>('/query/execute', req);
  return response.data;
};

// Query cost / row-count preview.
// Hand-typed until `npm run gen:api` regenerates schema.d.ts with the new
// PreviewResponse; shapes mirror the backend `PreviewResponse` in query.py.
export interface QueryPreviewWarning {
  type: string;
  message: string;
}

export interface QueryPreviewResponse {
  sql: string;
  supported: boolean;
  estimated_rows: number | null;
  estimated_cost: number | null;
  plan: Record<string, any> | null;
  warnings: QueryPreviewWarning[];
  message: string | null;
}

export const previewSQL = async (sql: string): Promise<QueryPreviewResponse> => {
  const response = await apiClient.post<QueryPreviewResponse>('/query/preview', { sql });
  return response.data;
};

export const uploadSchema = async (file: File, reset: boolean): Promise<IngestResponse> => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('reset', reset.toString());

  const response = await apiClient.post<IngestResponse>('/schema/ingest', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response.data;
};

export const getSchemaStatus = async (): Promise<SchemaStatusResponse> => {
  const response = await apiClient.get<SchemaStatusResponse>('/schema/status');
  return response.data;
};

export const refreshSchema = async (schemaName = 'public'): Promise<SchemaRefreshResponse> => {
  const response = await apiClient.post<SchemaRefreshResponse>('/schema/refresh', null, {
    params: { schema_name: schemaName },
  });
  return response.data;
};

/** Active connection's tables (all synced schemas). Pass `schemaName` to limit to one. */
export const getVisualizeSchema = async (schemaName?: string): Promise<any> => {
  const response = await apiClient.get<any>('/schema/visualize', {
    params: schemaName ? { schema_name: schemaName } : undefined,
    timeout: 120000, // 2 min — allow extra room for cold-start / pooled DB connections
  });
  return response.data;
};

// ── Schema catalog (per-user Schema page) ─────────────────────────────────────

export const getSchemaTables = async (schemaName?: string): Promise<SchemaTablesResponse> => {
  const response = await apiClient.get<SchemaTablesResponse>('/schema/tables', {
    params: schemaName ? { schema_name: schemaName } : undefined,
  });
  return response.data;
};

export const getSchemaExplanation = async (
  table: string,
  column?: string | null,
): Promise<SchemaExplanation> => {
  const response = await apiClient.get<SchemaExplanation>('/schema/explain', {
    params: { table, ...(column ? { column } : {}) },
    timeout: 60000, // LLM-backed generation can be slow on a cache miss
  });
  return response.data;
};

/**
 * Sync the active connection's schemas into its catalog.
 * - `schemas` given: exactly those (others are dropped from the catalog).
 * - omitted: the schemas already synced, or — first sync — every schema
 *   that has tables. (Never pass `schema_name=public` by default: databases
 *   that keep their tables in other schemas would sync "0 tables".)
 */
export const syncSchema = async (schemas?: string[]): Promise<SchemaSyncResponse> => {
  const response = await apiClient.post<SchemaSyncResponse>('/schema/sync', null, {
    params: schemas && schemas.length ? { schemas } : undefined,
    // FastAPI reads a repeated `schemas=a&schemas=b`, not axios' default `schemas[]=a`.
    paramsSerializer: { indexes: null },
    timeout: 180000,
  });
  return response.data;
};

export type SchemaInfo = Schemas['SchemaInfo'];

/** Schemas in the active connection's database, with table counts and sync state. */
export const listDatabaseSchemas = async (): Promise<SchemaInfo[]> =>
  (await apiClient.get<Schemas['SchemaListResponse']>('/schema/schemas', { timeout: 60000 })).data.schemas;

export const setTableDescription = async (
  id: number,
  user_description: string | null,
): Promise<CatalogTable> => {
  const response = await apiClient.patch<CatalogTable>(`/schema/tables/${id}`, { user_description });
  return response.data;
};

export const markTablesSeen = async (table_ids: number[]): Promise<{ updated: number }> => {
  const response = await apiClient.post<{ updated: number }>('/schema/tables/seen', { table_ids });
  return response.data;
};

export const getDatabaseConfig = async (): Promise<DatabaseConfig> => {
  const response = await apiClient.get<DatabaseConfig>('/config/database');
  return response.data;
};

export const updateDatabaseConfig = async (database_url: string): Promise<UpdateDatabaseResponse> => {
  const response = await apiClient.put<UpdateDatabaseResponse>('/config/database', { database_url });
  return response.data;
};

// ── Connections (multiple databases per user) ────────────────────────────────

export const listConnections = async (): Promise<Connection[]> => {
  const response = await apiClient.get<Connection[]>('/connections');
  return response.data;
};

export const createConnection = async (body: ConnectionCreate): Promise<Connection> => {
  const response = await apiClient.post<Connection>('/connections', body);
  return response.data;
};

export const updateConnection = async (
  id: string,
  body: ConnectionUpdate,
): Promise<Connection> => {
  const response = await apiClient.put<Connection>(`/connections/${id}`, body);
  return response.data;
};

export const deleteConnection = async (id: string): Promise<{ message: string }> => {
  const response = await apiClient.delete<{ message: string }>(`/connections/${id}`);
  return response.data;
};

export const testConnection = async (id: string): Promise<{ ok: boolean; message: string }> => {
  const response = await apiClient.post<{ ok: boolean; message: string }>(
    `/connections/${id}/test`,
  );
  return response.data;
};

export const selectConnection = async (id: string): Promise<Connection> => {
  const response = await apiClient.post<Connection>(`/connections/${id}/select`);
  return response.data;
};

/** Owner only. `allowed_tables: null` allows every table. */
export const updateConnectionPolicy = async (
  id: string,
  body: ConnectionPolicyUpdate,
): Promise<Connection> => {
  const response = await apiClient.put<Connection>(`/connections/${id}/policy`, body);
  return response.data;
};

/** Owner (and admin of the target workspace) only. `null` makes it private. */
export const shareConnection = async (
  id: string,
  workspaceId: string | null,
): Promise<Connection> => {
  const response = await apiClient.put<Connection>(`/connections/${id}/workspace`, {
    workspace_id: workspaceId,
  });
  return response.data;
};

// ── Workspaces (teams) ─────────────────────────────────────────────────────

export const listWorkspaces = async (): Promise<Workspace[]> =>
  (await apiClient.get<Workspace[]>('/workspaces')).data;

export const createWorkspace = async (name: string): Promise<Workspace> =>
  (await apiClient.post<Workspace>('/workspaces', { name })).data;

export const getWorkspace = async (id: string): Promise<WorkspaceDetail> =>
  (await apiClient.get<WorkspaceDetail>(`/workspaces/${id}`)).data;

export const renameWorkspace = async (id: string, name: string): Promise<WorkspaceDetail> =>
  (await apiClient.patch<WorkspaceDetail>(`/workspaces/${id}`, { name })).data;

export const deleteWorkspace = async (id: string): Promise<void> => {
  await apiClient.delete(`/workspaces/${id}`);
};

/** Admin: invite a verified account. They join only after accepting. */
export const inviteToWorkspace = async (
  id: string,
  email: string,
  role: WorkspaceRole,
): Promise<WorkspaceInvitation> =>
  (await apiClient.post<WorkspaceInvitation>(`/workspaces/${id}/invitations`, { email, role })).data;

export const cancelWorkspaceInvitation = async (id: string, invitationId: string): Promise<void> => {
  await apiClient.delete(`/workspaces/${id}/invitations/${invitationId}`);
};

/** Your pending invitations — drives the Team notification badge. */
export const listMyInvitations = async (): Promise<WorkspaceInvitation[]> =>
  (await apiClient.get<WorkspaceInvitation[]>('/workspaces/invitations')).data;

export const acceptInvitation = async (invitationId: string): Promise<Workspace> =>
  (await apiClient.post<Workspace>(`/workspaces/invitations/${invitationId}/accept`)).data;

export const declineInvitation = async (invitationId: string): Promise<void> => {
  await apiClient.post(`/workspaces/invitations/${invitationId}/decline`);
};

/** People you can invite: same email domain (+ exact email on any domain; admins: all). */
export const searchDirectory = async (q: string, workspaceId?: string): Promise<DirectoryUser[]> =>
  (
    await apiClient.get<DirectoryUser[]>('/workspaces/directory', {
      params: { q, ...(workspaceId ? { workspace_id: workspaceId } : {}) },
    })
  ).data;

// ── Platform admin (admins only) ────────────────────────────────────────────

export const adminListUsers = async (q = '', limit = 50, offset = 0): Promise<AdminUserList> =>
  (await apiClient.get<AdminUserList>('/admin/users', { params: { q, limit, offset } })).data;

export const adminGetUser = async (userId: string): Promise<AdminUserDetail> =>
  (await apiClient.get<AdminUserDetail>(`/admin/users/${userId}`)).data;

export const adminSetUserActive = async (userId: string, isActive: boolean): Promise<AdminUser> =>
  (await apiClient.patch<AdminUser>(`/admin/users/${userId}`, { is_active: isActive })).data;

export const adminGetChat = async (userId: string, sessionId: string): Promise<AdminChat> =>
  (await apiClient.get<AdminChat>(`/admin/users/${userId}/chats/${sessionId}`)).data;

export const adminDeleteChat = async (userId: string, sessionId: string): Promise<void> => {
  await apiClient.delete(`/admin/users/${userId}/chats/${sessionId}`);
};

export const adminDeleteConnection = async (userId: string, connectionId: string): Promise<void> => {
  await apiClient.delete(`/admin/users/${userId}/connections/${connectionId}`);
};

export const adminDeleteWorkspace = async (workspaceId: string): Promise<void> => {
  await apiClient.delete(`/admin/workspaces/${workspaceId}`);
};

/** Any signed-in user: whether the one-time owner setup is still pending. */
export const adminGetSetupStatus = async (): Promise<AdminSetupStatus> =>
  (await apiClient.get<AdminSetupStatus>('/admin/setup')).data;

/** Any signed-in user: claim the owner account with the server's ADMIN_SETUP_TOKEN (once). */
export const adminClaimOwner = async (token: string): Promise<AdminAccount> =>
  (await apiClient.post<AdminAccount>('/admin/setup', { token })).data;

export const adminListAdmins = async (): Promise<AdminAccount[]> =>
  (await apiClient.get<Schemas['AdminAccountList']>('/admin/admins')).data.items;

/** Any admin may make another account an admin. */
export const adminGrantAdmin = async (userId: string): Promise<AdminAccount> =>
  (await apiClient.post<AdminAccount>('/admin/admins', { user_id: userId })).data;

/** Owner only. */
export const adminRevokeAdmin = async (userId: string): Promise<void> => {
  await apiClient.delete(`/admin/admins/${userId}`);
};

/** Admin actions, newest first; `action` filters to one kind. */
export const adminListAudit = async (action?: string, limit = 50, offset = 0): Promise<AuditEventList> =>
  (
    await apiClient.get<AuditEventList>('/admin/audit', {
      params: { limit, offset, ...(action ? { action } : {}) },
    })
  ).data;

/** `null` = use the platform default; 0 = unlimited. */
export const adminSetDailyLimit = async (userId: string, limit: number | null): Promise<DailyLimit> =>
  (await apiClient.put<DailyLimit>(`/admin/users/${userId}/limit`, { daily_query_limit: limit })).data;

export const adminListReactivationRequests = async (
  status: ReactivationStatusFilter = 'pending',
): Promise<ReactivationRequestList> =>
  (await apiClient.get<ReactivationRequestList>('/admin/reactivation-requests', { params: { status, limit: 200 } }))
    .data;

/** Approve reactivates the account; reject leaves it deactivated. The user is emailed either way. */
export const adminDecideReactivation = async (requestId: string, approve: boolean): Promise<ReactivationRequest> =>
  (
    await apiClient.post<ReactivationRequest>(
      `/admin/reactivation-requests/${requestId}/${approve ? 'approve' : 'reject'}`,
    )
  ).data;

/**
 * Deactivated account → ask the admins to reactivate it. `token` comes from the
 * ACCOUNT_DEACTIVATED sign-in error (`details.detail`); no session needed.
 */
export const requestReactivation = async (token: string, message?: string): Promise<{ message: string }> =>
  // Plain axios (like sign-in itself): the shared client's 401 handler would
  // force a re-auth redirect and its global toast would duplicate the form's error.
  (
    await axios.post<{ message: string }>(`${apiClient.defaults.baseURL}/auth/reactivation-request`, {
      token,
      message: message || null,
    })
  ).data;

/** The reactivation token carried by an ACCOUNT_DEACTIVATED error, if any. */
export const reactivationTokenFrom = (err: ApiError): string | null => {
  const d = err.details as { detail?: unknown } | undefined;
  return err.code === 'ACCOUNT_DEACTIVATED' && typeof d?.detail === 'string' ? d.detail : null;
};

export const changeWorkspaceMemberRole = async (
  id: string,
  userId: string,
  role: WorkspaceRole,
): Promise<WorkspaceMember> =>
  (await apiClient.patch<WorkspaceMember>(`/workspaces/${id}/members/${userId}`, { role })).data;

/** Admins remove anyone; passing your own id leaves the workspace. */
export const removeWorkspaceMember = async (id: string, userId: string): Promise<void> => {
  await apiClient.delete(`/workspaces/${id}/members/${userId}`);
};

export const listWorkspaceGlossary = async (id: string): Promise<WorkspaceGlossaryEntry[]> =>
  (await apiClient.get<WorkspaceGlossaryEntry[]>(`/workspaces/${id}/glossary`)).data;

export const createWorkspaceGlossaryEntry = async (
  id: string,
  term: string,
  definition: string,
): Promise<WorkspaceGlossaryEntry> =>
  (await apiClient.post<WorkspaceGlossaryEntry>(`/workspaces/${id}/glossary`, { term, definition })).data;

export const deleteWorkspaceGlossaryEntry = async (id: string, entryId: number): Promise<void> => {
  await apiClient.delete(`/workspaces/${id}/glossary/${entryId}`);
};

export const getLLMConfig = async (): Promise<LLMConfig> => {
  const response = await apiClient.get<LLMConfig>('/config/llm');
  return response.data;
};

export const updateLLMConfig = async (req: UpdateLLMRequest): Promise<UpdateLLMResponse> => {
  const response = await apiClient.put<UpdateLLMResponse>('/config/llm', req);
  return response.data;
};

export const getAvailableModels = async (): Promise<ModelsMap> => {
  const response = await apiClient.get<ModelsMap>('/config/models');
  return response.data;
};

export const getRagConfig = async (): Promise<RagConfig> => {
  const response = await apiClient.get<RagConfig>('/config/rag');
  return response.data;
};

export const updateRagConfig = async (updates: RagConfigUpdate): Promise<RagConfig> => {
  const response = await apiClient.put<RagConfig>('/config/rag', updates);
  return response.data;
};

export const getHistory = async (limit = 50, offset = 0): Promise<HistoryListResponse> => {
  const response = await apiClient.get<HistoryListResponse>('/history', {
    params: { limit, offset },
  });
  return response.data;
};

export const clearHistory = async (): Promise<void> => {
  await apiClient.delete('/history');
};

// Session API functions
export const createSession = async (): Promise<{ id: string; title: string; created_at: string; updated_at: string }> => {
  const response = await apiClient.post('/sessions');
  return response.data;
};

export const getSessions = async (limit = 50, offset = 0): Promise<SessionListResponse> => {
  const response = await apiClient.get('/sessions', {
    params: { limit, offset },
  });
  return response.data;
};

export const getSession = async (sessionId: string): Promise<SessionDetail> => {
  const response = await apiClient.get(`/sessions/${sessionId}`);
  return response.data;
};

export const deleteSession = async (sessionId: string): Promise<void> => {
  await apiClient.delete(`/sessions/${sessionId}`);
};

export const deleteAllSessions = async (): Promise<void> => {
  await apiClient.delete('/sessions');
};

export type AddMessageRequest = Schemas['AddMessageRequest'];

export const addSessionMessage = async (sessionId: string, req: AddMessageRequest): Promise<any> => {
  const response = await apiClient.post(`/sessions/${sessionId}/messages`, req);
  return response.data;
};

export const checkHealth = async (): Promise<boolean> => {
  try {
    await apiClient.get('/health', { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
};

// SQL Version Management functions
export type SaveVersionRequest = Schemas['SaveVersionRequest'];

export type SaveVersionResponse = Schemas['SaveVersionResponse'];

export interface SQLVersion {
  version: number;
  sql: string;
  results?: Record<string, any>[];
  success: boolean;
  timestamp: Date;
  is_original: boolean;
}

export const saveSQLVersion = async (data: SaveVersionRequest): Promise<SaveVersionResponse> => {
  const response = await apiClient.post('/query/save-version', data);
  return response.data;
};

export const getSQLVersions = async (messageId: number): Promise<{ versions: SQLVersion[]; total_versions: number }> => {
  const response = await apiClient.get(`/query/versions/${messageId}`);
  return response.data;
};

// Analytics API functions
export const analyticsAPI = {
  getSummary: async (days = 30) => {
    const response = await apiClient.get('/analytics/summary', { params: { days } });
    return response.data;
  },
  getPopularQueries: async (limit = 10, days = 30) => {
    const response = await apiClient.get('/analytics/popular-queries', { params: { limit, days } });
    return response.data;
  },
  getFailurePatterns: async (days = 30) => {
    const response = await apiClient.get('/analytics/failure-patterns', { params: { days } });
    return response.data;
  },
  getTableUsage: async (limit = 20, days = 30) => {
    const response = await apiClient.get('/analytics/table-usage', { params: { limit, days } });
    return response.data;
  },
  getIntentDistribution: async (days = 30) => {
    const response = await apiClient.get('/analytics/intent-distribution', { params: { days } });
    return response.data;
  },
  getPromptVersions: async (days = 30) => {
    const response = await apiClient.get('/analytics/prompt-versions', { params: { days } });
    return response.data;
  },
  resetAnalytics: async () => {
    const response = await apiClient.delete('/analytics/reset');
    return response.data;
  },
  getCacheStats: async (): Promise<CacheStats> => {
    const response = await apiClient.get('/analytics/cache-stats');
    return response.data;
  },
  getLatencyBreakdown: async (): Promise<LatencyBreakdown> => {
    const response = await apiClient.get('/analytics/latency-breakdown');
    return response.data;
  },
};

export type LatencyBreakdown = Schemas['LatencyBreakdown'];

export type CacheStats = Schemas['CacheStats'];

export type DeepHealthResponse = Schemas['DeepHealthResponse'];

export const getDeepHealth = async (): Promise<DeepHealthResponse> => {
  const response = await apiClient.get<DeepHealthResponse>('/health/deep');
  return response.data;
};

// ── Profile / BYOK API ────────────────────────────────────────────────────────

export type APIKeyStatusItem = Schemas['APIKeyStatusItem'];

export type APIKeyStatusResponse = Schemas['APIKeyStatusResponse'];

export const getAPIKeyStatus = async (): Promise<APIKeyStatusResponse> => {
  const response = await apiClient.get<APIKeyStatusResponse>('/profile/api-keys');
  return response.data;
};

export const saveAPIKey = async (provider: string, api_key: string): Promise<{ provider: string; key_preview: string; message: string }> => {
  const response = await apiClient.put(`/profile/api-keys/${provider}`, { api_key });
  return response.data;
};

export const deleteAPIKey = async (provider: string): Promise<{ provider: string; message: string }> => {
  const response = await apiClient.delete(`/profile/api-keys/${provider}`);
  return response.data;
};

// ── Phase 1: Instructions ─────────────────────────────────────────────────────

export const getInstructions = async () => {
  const r = await apiClient.get('/instructions');
  return r.data;
};

export const updateInstructions = async (data: { content: string; enabled: boolean }) => {
  const r = await apiClient.put('/instructions', data);
  return r.data;
};

// ── Phase 1: User Settings ────────────────────────────────────────────────────

export const getUserSettings = async () => {
  const r = await apiClient.get('/settings');
  return r.data;
};

export const patchUserSettings = async (data: Record<string, unknown>) => {
  const r = await apiClient.patch('/settings', data);
  return r.data;
};

// ── Phase 1: Saved Queries ────────────────────────────────────────────────────

export const getSavedQueries = async (params?: {
  search?: string;
  starred?: boolean;
  limit?: number;
  offset?: number;
}) => {
  const r = await apiClient.get('/saved-queries', { params });
  return r.data;
};

export const createSavedQuery = async (data: {
  title?: string;
  nl_prompt: string;
  generated_sql: string;
  dialect?: string;
}) => {
  const r = await apiClient.post('/saved-queries', data);
  return r.data;
};

export const updateSavedQuery = async (id: number, data: { title?: string; starred?: boolean }) => {
  const r = await apiClient.patch(`/saved-queries/${id}`, data);
  return r.data;
};

export const deleteSavedQuery = async (id: number) => {
  await apiClient.delete(`/saved-queries/${id}`);
};

export const runSavedQuery = async (id: number) => {
  const r = await apiClient.post(`/saved-queries/${id}/run`);
  return r.data;
};

// ── Phase 1: Usage ────────────────────────────────────────────────────────────

export const getUsage = async (period: 'today' | '7d' | '30d' = '7d') => {
  const r = await apiClient.get('/usage', { params: { period } });
  return r.data;
};

// ── Phase 1: Data Export ──────────────────────────────────────────────────────

export const requestDataExport = async () => {
  const r = await apiClient.post('/data/export');
  return r.data;
};

export const getDataExportStatus = async (jobId: string) => {
  const r = await apiClient.get(`/data/export/${jobId}`);
  return r.data;
};

// ── Feedback ──────────────────────────────────────────────────────────────────

export const submitFeedback = async (data: {
  question: string;
  generated_sql: string;
  feedback_type: 'positive' | 'negative';
  error_type?: string;
  user_correction?: string;
  user_notes?: string;
}): Promise<{ success: boolean; message: string }> => {
  const r = await apiClient.post('/feedback', data);
  return r.data;
};

// ── Training Data ─────────────────────────────────────────────────────────────

export interface TrainingStats {
  total_records: number;
  unused_records: number;
  used_records: number;
  avg_success_score: number;
  intent_distribution: Record<string, number>;
}

export interface FineTuningJob {
  job_id: string;
  status: string;
  model: string | null;
  created_at: number | null;
  finished_at?: number | null;
  trained_tokens?: number | null;
  error?: string | null;
}

export const trainingAPI = {
  getStats: async (): Promise<TrainingStats> => {
    const r = await apiClient.get('/training/stats');
    return r.data;
  },
  exportData: async (format: 'json' | 'jsonl' = 'jsonl', limit = 1000): Promise<string> => {
    const r = await apiClient.get('/training/export', { params: { format, limit, include_used: false } });
    return r.data;
  },
  downloadData: async (format: 'json' | 'jsonl' = 'jsonl', limit = 1000): Promise<void> => {
    const token = getToken();
    const response = await fetch(
      `/api/v1/training/download?format=${format}&limit=${limit}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) throw new Error('Download failed');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `training_data.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
  markUsed: async (ids: number[]): Promise<{ marked_count: number }> => {
    const r = await apiClient.post('/training/mark-used', ids);
    return r.data;
  },
  prepareFile: async (format: 'jsonl' = 'jsonl', limit = 1000): Promise<{ file_path: string }> => {
    const r = await apiClient.post('/fine-tuning/prepare', null, { params: { format, limit } });
    return r.data;
  },
  startJob: async (model: string, trainingFilePath: string): Promise<{ job_id: string; status: string }> => {
    const r = await apiClient.post('/fine-tuning/start', null, { params: { model, training_file_path: trainingFilePath } });
    return r.data;
  },
  getJobStatus: async (jobId: string): Promise<FineTuningJob> => {
    const r = await apiClient.get(`/fine-tuning/status/${jobId}`);
    return r.data;
  },
  listJobs: async (limit = 10): Promise<FineTuningJob[]> => {
    const r = await apiClient.get('/fine-tuning/jobs', { params: { limit } });
    return r.data;
  },
  deployModel: async (modelId: string): Promise<{ deployed: boolean; active_model: string }> => {
    const r = await apiClient.post('/fine-tuning/deploy', null, { params: { model_id: modelId } });
    return r.data;
  },
};

// ── Phase 1: Account ──────────────────────────────────────────────────────────

export const getRetention = async () => {
  const r = await apiClient.get('/account/retention');
  return r.data;
};

export const updateRetention = async (data_retention: string) => {
  const r = await apiClient.put('/account/retention', { data_retention });
  return r.data;
};

export const requestAccountDeletion = async (confirm: string) => {
  const r = await apiClient.post('/account/delete', { confirm });
  return r.data;
};

export const cancelAccountDeletion = async () => {
  const r = await apiClient.post('/account/delete/cancel');
  return r.data;
};

// ── Phase 1: Auth Sessions ────────────────────────────────────────────────────

export const getAuthSessions = async () => {
  const r = await apiClient.get('/auth-sessions');
  return r.data;
};

export const revokeAuthSession = async (id: string) => {
  await apiClient.delete(`/auth-sessions/${id}`);
};

export const revokeAllAuthSessions = async () => {
  const r = await apiClient.delete('/auth-sessions');
  return r.data;
};

export const getLoginActivity = async (limit = 20) => {
  const r = await apiClient.get('/login-activity', { params: { limit } });
  return r.data;
};

// ── Phase 1: History v2 ───────────────────────────────────────────────────────

export const exportHistoryFile = async (format: 'csv' | 'json'): Promise<Blob> => {
  const r = await apiClient.get('/history/export', {
    params: { format },
    responseType: 'blob',
  });
  return r.data;
};

export const clearAllHistory = async (confirm: string) => {
  const r = await apiClient.post('/history/clear', { confirm });
  return r.data;
};

// ── Phase 2: Query Templates ──────────────────────────────────────────────────

export type TemplateParameter = Schemas['TemplateParameter'];

export type QueryTemplate = Schemas['QueryTemplateOut'];

export const getTemplates = async (params?: { search?: string; limit?: number; offset?: number }) => {
  const r = await apiClient.get('/query-templates', { params });
  return r.data as { items: QueryTemplate[]; total: number };
};

export const createTemplate = async (d: {
  name: string;
  description?: string;
  template_nl: string;
  template_sql: string;
  parameters?: TemplateParameter[];
  tags?: string[];
}) => {
  const r = await apiClient.post('/query-templates', d);
  return r.data as QueryTemplate;
};

export const updateTemplate = async (
  id: number,
  d: Partial<{ name: string; description: string; template_nl: string; template_sql: string; parameters: TemplateParameter[]; tags: string[] }>,
) => {
  const r = await apiClient.patch(`/query-templates/${id}`, d);
  return r.data as QueryTemplate;
};

export const deleteTemplate = async (id: number) => {
  await apiClient.delete(`/query-templates/${id}`);
};

export const renderTemplate = async (id: number, values: Record<string, string>) => {
  const r = await apiClient.post(`/query-templates/${id}/render`, { values });
  return r.data as { nl: string; sql: string; missing_params: string[] };
};

// ── Phase 2: Favorited Tables ─────────────────────────────────────────────────

export type FavoritedTable = Schemas['FavoritedTableOut'];
export type FavoritedTableListResponse = Schemas['FavoritedTableListResponse'];

export const getFavoritedTables = async () => {
  const r = await apiClient.get('/favorited-tables');
  return (r.data as FavoritedTableListResponse).items;
};

export const pinTable = async (d: { table_name: string; schema_name?: string; note?: string }) => {
  const r = await apiClient.post('/favorited-tables', d);
  return r.data as FavoritedTable;
};

export const updatePinnedTable = async (id: number, note: string | null) => {
  const r = await apiClient.patch(`/favorited-tables/${id}`, { note });
  return r.data as FavoritedTable;
};

export const unpinTable = async (id: number) => {
  await apiClient.delete(`/favorited-tables/${id}`);
};

// ── Phase 2: Glossary ─────────────────────────────────────────────────────────

export type GlossaryEntry = Schemas['GlossaryEntryOut'];

export const getGlossary = async (search?: string) => {
  const r = await apiClient.get('/glossary', { params: { search, limit: 50 } });
  return r.data as { items: GlossaryEntry[]; total: number };
};

export const createGlossaryEntry = async (d: { term: string; definition: string }) => {
  const r = await apiClient.post('/glossary', d);
  return r.data as GlossaryEntry;
};

export const updateGlossaryEntry = async (id: number, d: { term?: string; definition?: string }) => {
  const r = await apiClient.patch(`/glossary/${id}`, d);
  return r.data as GlossaryEntry;
};

export const deleteGlossaryEntry = async (id: number) => {
  await apiClient.delete(`/glossary/${id}`);
};

// ── Phase 2: Notifications ────────────────────────────────────────────────────

export type NotificationPrefs = Schemas['NotificationPrefsOut'];

export const getNotificationPrefs = async () => {
  const r = await apiClient.get('/notifications/preferences');
  return r.data as NotificationPrefs;
};

export const updateNotificationPrefs = async (d: Partial<NotificationPrefs>) => {
  const r = await apiClient.patch('/notifications/preferences', d);
  return r.data as NotificationPrefs;
};

// ── Export & Share ────────────────────────────────────────────────────────────

export type ExportFormat = 'csv' | 'json' | 'sql' | 'pdf';

/** Export a query + its result set and trigger a browser download. */
export const exportQuery = async (
  format: ExportFormat,
  sql: string,
  question: string | null,
  rows: Record<string, unknown>[],
): Promise<void> => {
  const response = await apiClient.post(
    '/exports/query',
    { sql, question, rows, format },
    { responseType: 'blob' },
  );
  const url = URL.createObjectURL(response.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `query_export.${format}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export interface ShareCreateResponse {
  id: string;
  token: string;
  url: string;
  expires_at: string | null;
}

export const createShare = async (d: {
  sql: string;
  question?: string | null;
  title?: string | null;
  rows?: Record<string, unknown>[];
  expires_in_days?: number | null;
}): Promise<ShareCreateResponse> => {
  const r = await apiClient.post('/shares', d);
  return r.data as ShareCreateResponse;
};

export interface SharedSnapshot {
  title: string | null;
  question: string;
  sql: string;
  results: Record<string, unknown>[];
  created_at: string;
  expires_at: string | null;
}

/** Public: fetch a shared query snapshot by token (no auth required). */
export const getSharedQuery = async (token: string): Promise<SharedSnapshot> => {
  const r = await apiClient.get(`/shares/${token}`);
  return r.data as SharedSnapshot;
};

export const revokeShare = async (id: string): Promise<void> => {
  await apiClient.delete(`/shares/${id}`);
};

export interface ShareDeliveryResponse {
  sent: boolean;
  message: string;
}

export const emailShare = async (id: string, to_email: string): Promise<ShareDeliveryResponse> => {
  const r = await apiClient.post(`/shares/${id}/email`, { to_email });
  return r.data as ShareDeliveryResponse;
};

export const slackShare = async (id: string): Promise<ShareDeliveryResponse> => {
  const r = await apiClient.post(`/shares/${id}/slack`);
  return r.data as ShareDeliveryResponse;
};

// ── Auto Charting & Dashboards ────────────────────────────────────────────────

export interface DashboardWidget {
  id: string;
  dashboard_id: string;
  title: string;
  nl_prompt: string | null;
  sql: string;
  chart_type: string;
  chart_config: Record<string, unknown> | null;
  layout: Record<string, unknown> | null;
  position: number;
  created_at: string;
}

export interface Dashboard {
  id: string;
  name: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
  widgets: DashboardWidget[];
}

export interface DashboardSummary {
  id: string;
  name: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
  widget_count: number;
}

export interface DashboardListResponse {
  items: DashboardSummary[];
  total: number;
}

export interface WidgetInput {
  title?: string;
  nl_prompt?: string | null;
  sql?: string;
  chart_type?: string;
  chart_config?: Record<string, unknown> | null;
  layout?: Record<string, unknown> | null;
  position?: number;
}

export interface WidgetRefreshResult {
  widget_id: string;
  title: string;
  chart_type: string;
  chart_config: Record<string, unknown> | null;
  rows: Record<string, unknown>[];
  row_count: number;
  error: string | null;
}

export interface DashboardRefreshResponse {
  dashboard_id: string;
  widgets: WidgetRefreshResult[];
}

export interface ChartRecommendationResponse {
  chart_type: string;
  x_axis: string | null;
  y_axis: string | null;
  reason: string;
}

export const getDashboards = async (params?: { limit?: number; offset?: number }): Promise<DashboardListResponse> => {
  const r = await apiClient.get('/dashboards', { params });
  return r.data as DashboardListResponse;
};

export const getDashboard = async (id: string): Promise<Dashboard> => {
  const r = await apiClient.get(`/dashboards/${id}`);
  return r.data as Dashboard;
};

export const createDashboard = async (d: { name: string; widgets?: WidgetInput[] }): Promise<Dashboard> => {
  const r = await apiClient.post('/dashboards', d);
  return r.data as Dashboard;
};

export const renameDashboard = async (id: string, name: string): Promise<Dashboard> => {
  const r = await apiClient.patch(`/dashboards/${id}`, { name });
  return r.data as Dashboard;
};

export const duplicateDashboard = async (id: string): Promise<Dashboard> => {
  const r = await apiClient.post(`/dashboards/${id}/duplicate`);
  return r.data as Dashboard;
};

export const deleteDashboard = async (id: string): Promise<void> => {
  await apiClient.delete(`/dashboards/${id}`);
};

export const refreshDashboard = async (id: string): Promise<DashboardRefreshResponse> => {
  const r = await apiClient.post(`/dashboards/${id}/refresh`, null, { timeout: 120000 });
  return r.data as DashboardRefreshResponse;
};

export const addDashboardWidget = async (id: string, widget: WidgetInput): Promise<Dashboard> => {
  const r = await apiClient.post(`/dashboards/${id}/widgets`, widget);
  return r.data as Dashboard;
};

export const updateDashboardWidget = async (id: string, widgetId: string, updates: WidgetInput): Promise<Dashboard> => {
  const r = await apiClient.patch(`/dashboards/${id}/widgets/${widgetId}`, updates);
  return r.data as Dashboard;
};

export const deleteDashboardWidget = async (id: string, widgetId: string): Promise<Dashboard> => {
  const r = await apiClient.delete(`/dashboards/${id}/widgets/${widgetId}`);
  return r.data as Dashboard;
};

export const reorderDashboardWidgets = async (id: string, widgetIds: string[]): Promise<Dashboard> => {
  const r = await apiClient.post(`/dashboards/${id}/widgets/reorder`, { widget_ids: widgetIds });
  return r.data as Dashboard;
};

export const recommendChartApi = async (
  columns: Record<string, unknown>[],
  rows: Record<string, unknown>[],
): Promise<ChartRecommendationResponse> => {
  const r = await apiClient.post('/dashboards/recommend-chart', { columns, rows });
  return r.data as ChartRecommendationResponse;
};

// ── Scheduled Queries & Alerts ────────────────────────────────────────────────

export interface Schedule {
  id: string;
  connection_id: string;
  name: string;
  nl_prompt: string;
  cron_expr: string;
  raw_schedule_text: string | null;
  timezone: string;
  is_paused: boolean;
  notify_email: boolean;
  notify_in_app: boolean;
  notify_condition: 'always' | 'on_results' | 'on_change';
  is_builtin: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: string | null;
  consecutive_failures: number;
  created_at: string;
  updated_at: string;
}

export interface ScheduleListResponse {
  items: Schedule[];
}

export interface ScheduleCreate {
  connection_id: string;
  name: string;
  nl_prompt: string;
  schedule_text: string;
  timezone?: string;
  notify_email?: boolean;
  notify_condition?: 'always' | 'on_results' | 'on_change';
}

export interface ScheduleUpdate {
  name?: string;
  nl_prompt?: string;
  schedule_text?: string;
  timezone?: string;
  notify_email?: boolean;
  notify_condition?: 'always' | 'on_results' | 'on_change';
}

export interface ScheduleRun {
  id: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  row_count: number | null;
  generated_sql: string | null;
  error: string | null;
  notified: boolean;
  duration_ms: number | null;
}

export interface ScheduleHistoryResponse {
  items: ScheduleRun[];
  total: number;
}

export const getSchedules = async (connectionId?: string): Promise<ScheduleListResponse> => {
  const r = await apiClient.get('/schedules', { params: connectionId ? { connection_id: connectionId } : undefined });
  return r.data as ScheduleListResponse;
};

export const createSchedule = async (body: ScheduleCreate): Promise<Schedule> => {
  const r = await apiClient.post('/schedules', body);
  return r.data as Schedule;
};

export const updateSchedule = async (id: string, body: ScheduleUpdate): Promise<Schedule> => {
  const r = await apiClient.put(`/schedules/${id}`, body);
  return r.data as Schedule;
};

export const deleteSchedule = async (id: string): Promise<void> => {
  await apiClient.delete(`/schedules/${id}`);
};

export const pauseSchedule = async (id: string): Promise<Schedule> => {
  const r = await apiClient.post(`/schedules/${id}/pause`);
  return r.data as Schedule;
};

export const resumeSchedule = async (id: string): Promise<Schedule> => {
  const r = await apiClient.post(`/schedules/${id}/resume`);
  return r.data as Schedule;
};

export const runScheduleNow = async (id: string): Promise<ScheduleRun> => {
  const r = await apiClient.post(`/schedules/${id}/run-now`, null, { timeout: 120000 });
  return r.data as ScheduleRun;
};

export const getScheduleHistory = async (
  id: string,
  params?: { limit?: number; offset?: number },
): Promise<ScheduleHistoryResponse> => {
  const r = await apiClient.get(`/schedules/${id}/history`, { params });
  return r.data as ScheduleHistoryResponse;
};

// ── Semantic Layer / Metrics Catalog ──────────────────────────────────────────

export interface Metric {
  metric_id: string;
  connection_id: string;
  name: string;
  description: string | null;
  sql_definition: string;
  dimensions: string[];
  tags: string[];
  owner: string | null;
  certified: boolean;
  is_builtin: boolean;
  validation_errors: string[];
  created_at: string;
  updated_at: string;
}

export interface MetricListResponse {
  items: Metric[];
  total: number;
}

export interface MetricCreate {
  name: string;
  description?: string | null;
  sql_definition: string;
  dimensions?: string[];
  tags?: string[];
  owner?: string | null;
}

export interface MetricUpdate {
  name?: string;
  description?: string | null;
  sql_definition?: string;
  dimensions?: string[];
  tags?: string[];
  owner?: string | null;
}

export interface MetricPreviewResponse {
  ok: boolean;
  row_count: number | null;
  rows: Record<string, unknown>[] | null;
  estimated_rows: number | null;
  estimated_cost: number | null;
  message: string | null;
  error: string | null;
}

export const getMetrics = async (params?: {
  search?: string;
  tag?: string;
  certified_only?: boolean;
  limit?: number;
  offset?: number;
}): Promise<MetricListResponse> => {
  const r = await apiClient.get('/metrics', { params });
  return r.data as MetricListResponse;
};

export const createMetric = async (body: MetricCreate): Promise<Metric> => {
  const r = await apiClient.post('/metrics', body);
  return r.data as Metric;
};

export const updateMetric = async (id: string, body: MetricUpdate): Promise<Metric> => {
  const r = await apiClient.put(`/metrics/${id}`, body);
  return r.data as Metric;
};

export const deleteMetric = async (id: string): Promise<void> => {
  await apiClient.delete(`/metrics/${id}`);
};

export const certifyMetric = async (id: string): Promise<Metric> => {
  const r = await apiClient.post(`/metrics/${id}/certify`);
  return r.data as Metric;
};

export const uncertifyMetric = async (id: string): Promise<Metric> => {
  const r = await apiClient.post(`/metrics/${id}/uncertify`);
  return r.data as Metric;
};

export const previewMetric = async (id: string, execute = false): Promise<MetricPreviewResponse> => {
  const r = await apiClient.post(`/metrics/${id}/preview`, null, { params: { execute } });
  return r.data as MetricPreviewResponse;
};

// ── Phase 2: Change Password ──────────────────────────────────────────────────

export const changePassword = async (current_password: string, new_password: string) => {
  const r = await apiClient.post('/auth/change-password', { current_password, new_password });
  return r.data as { message: string };
};

// ── Phase 2: Tutorial & Onboarding ───────────────────────────────────────────

export type TutorialProgress = Schemas['TutorialProgressOut'];

export const getTutorialProgress = async () => {
  const r = await apiClient.get('/tutorial');
  return r.data as TutorialProgress;
};

export const patchTutorialProgress = async (d: { completed_steps?: string[]; dismissed?: boolean }) => {
  const r = await apiClient.patch('/tutorial', d);
  return r.data as TutorialProgress;
};

export type OnboardingState = Schemas['OnboardingOut'];

export const getOnboarding = async () => {
  const r = await apiClient.get('/onboarding');
  return r.data as OnboardingState;
};

export const patchOnboarding = async (completed_items: string[]) => {
  const r = await apiClient.patch('/onboarding', { completed_items });
  return r.data as OnboardingState;
};

export default apiClient;
