/**
 * The only module that performs HTTP. Everything else goes through hooks/.
 */
import createClient from "openapi-fetch";
import { API_BASE_URL, HTTP_METHOD, type HttpMethod } from "../config/constants";
import { ApiError, fromNetworkFailure, fromResponse } from "./errors";
import type { paths } from "./schema";

/**
 * Typed client generated from the backend OpenAPI schema.
 *
 * Developer note: the base URL is absolute because Request in Node (tests)
 * rejects relative URLs. fetch is looked up on every call instead of being
 * captured once, so test mocks installed after import are still used.
 */
export const api = createClient<paths>({
  baseUrl: `${window.location.origin}${API_BASE_URL}`,
  fetch: (input) => globalThis.fetch(input),
});

/** Shape every openapi-fetch call resolves to. */
interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Run one API call and return its data, or throw an ApiError.
 *
 * Developer note: fetch only rejects when no response arrived at all. For a GET
 * that just means "unreachable". For a write it means the server may have
 * applied the change before the connection dropped, so the error kind becomes
 * "unknown_outcome" and the UI tells the user to refresh instead of retrying.
 *
 * @param method HTTP method of the call, used to classify network failures.
 * @param call A function that performs the openapi-fetch request.
 * @returns The response body.
 * @throws {ApiError} For any non-2xx response or network failure.
 */
export async function request<T>(
  method: HttpMethod,
  call: () => Promise<FetchResult<T>>,
): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await call();
  } catch (cause) {
    throw fromNetworkFailure(method, cause);
  }
  if (!result.response.ok) {
    throw fromResponse(result.response.status, result.error, method);
  }
  // The trust boundary: openapi-fetch types `data` from the schema but leaves it optional in this
  // generic wrapper, and the body is not validated at runtime (same as openapi-fetch itself).
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: server data enters here, owner-approved until runtime validation
  return result.data as T;
}

/** Upload fields: files or plain strings. */
export type MultipartFields = Record<string, Blob | string>;

/**
 * Serialize upload fields as multipart/form-data.
 *
 * @param fields Field values: files or plain strings.
 * @returns The form data to send.
 */
function toFormData(fields: MultipartFields): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    // Pass the file name explicitly: some FormData implementations send "blob" otherwise,
    // and the server picks the parser by file extension.
    if (value instanceof Blob && "name" in value) data.append(name, value, String(value.name));
    else data.append(name, value);
  }
  return data;
}

/**
 * POST a multipart upload and return the response body.
 *
 * Developer note: the generated schema types upload fields as `string` (OpenAPI's "binary"
 * format), so a typed openapi-fetch call would need a cast to accept a File. This helper sends
 * the real FormData with plain fetch instead; the browser sets the multipart boundary. Errors
 * go through the same `request` classification as every other call.
 *
 * @param path API path below the base URL, already filled in.
 * @param fields Field values: files or plain strings.
 * @returns The response body.
 */
export function postMultipart<T>(path: string, fields: MultipartFields): Promise<T> {
  return request<T>(HTTP_METHOD.POST, async () => {
    const response = await globalThis.fetch(`${window.location.origin}${API_BASE_URL}${path}`, {
      method: HTTP_METHOD.POST,
      body: toFormData(fields),
    });
    const body: unknown = await response.json().catch(() => null);
    // The one unchecked step, as in openapi-fetch itself: the body is trusted to match T.
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: server data enters here, owner-approved until runtime validation
    return response.ok ? { data: body as T, response } : { error: body, response };
  });
}

/**
 * URL of a job's Server-Sent Events stream, for EventSource (which openapi-fetch cannot open).
 *
 * @param jobId Job id.
 * @returns Same-origin stream URL.
 */
export function jobEventsUrl(jobId: number): string {
  return `${API_BASE_URL}/jobs/${jobId}/events`;
}

export { ApiError };
