export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: { items: string[] };

  constructor(status: number, code: string, details?: { items: string[] }) {
    super(code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const MAX_JSON_BYTES = 2048;

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    const items=error.code==='stock_unavailable'&&Array.isArray(error.details?.items)
      ? [...new Set(error.details.items.filter(item=>typeof item==='string'&&item.trim()).map(item=>item.trim().slice(0,160)))].slice(0,20)
      : [];
    // Short database error codes (for example 42883) help the seller report a failing admin action.
    const dbCode=(error as {databaseCode?:unknown}).databaseCode;
    const diagnostic=error.status>=500&&typeof dbCode==='string'&&/^[0-9A-Za-z]{5,8}$/.test(dbCode)?{dbCode}:{};
    return jsonResponse(items.length?{error:error.code,items}:{error:error.code,...diagnostic},error.status);
  }
  return jsonResponse({ error: 'service_unavailable', kind: error instanceof Error ? error.name : 'unknown' }, 503);
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  let matches = false;
  try { matches = Boolean(origin && new URL(origin).origin === new URL(request.url).origin); }
  catch { matches = false; }
  if (!matches) throw new HttpError(403, 'origin_not_allowed');
}

export async function readSameOriginJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  assertSameOrigin(request);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'json_required');
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > maxBytes) throw new HttpError(413, 'body_too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'invalid_json');
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, 'body_too_large');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const text = new TextDecoder().decode(bytes);
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new HttpError(400, 'invalid_json'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_profile');
  return body as Record<string, unknown>;
}


