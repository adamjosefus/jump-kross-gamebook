type WebHandler = (request: Request) => Promise<Response>;

/** The header naming the build that answered; the client reloads when it runs another one. */
export const APP_VERSION_HEADER = 'x-app-version';

const base64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/**
 * Weak, since the proxy in front of the function compresses the body: the bytes change, what they
 * mean does not.
 */
const etagOf = async (body: ArrayBuffer) =>
  `W/"${base64Url(await crypto.subtle.digest('SHA-1', body))}"`;

/** Whether `If-None-Match` names this tag; a weak comparison, as for a GET it should be. */
const matches = (ifNoneMatch: string | null, etag: string) => {
  if (ifNoneMatch === null) {
    return false;
  }

  const bare = (tag: string) => tag.trim().replace(/^W\//, '');
  return ifNoneMatch.split(',').some((tag) => tag.trim() === '*' || bare(tag) === bare(etag));
};

/**
 * Lets a phone ask again for what it already has without downloading it again. A successful GET
 * gets an ETag from its body and is kept by the browser, which checks it with the server every
 * time (`no-cache`) and only for itself (`private`, the answer belongs to the device's session).
 * When the phone sends back the tag of a body that has not changed, the answer is a bodyless 304
 * and the browser takes the body from its cache: a poll of a team that did not move transfers only
 * headers. The handler still runs in full, so the device is still seen and the state still read.
 *
 * Every answer of the API also names the build (`appVersion`) that gave it.
 */
export const withHttpCache =
  (handler: WebHandler, appVersion?: string): WebHandler =>
  async (request) => {
    const response = await handler(request);
    // A response's own headers may be immutable; the answer is built anew with a copy.
    const headers = new Headers(response.headers);
    if (appVersion !== undefined) {
      headers.set(APP_VERSION_HEADER, appVersion);
    }

    if (request.method !== 'GET' || response.status !== 200) {
      return appVersion === undefined
        ? response
        : new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
    }

    const body = await response.arrayBuffer();
    const etag = await etagOf(body);
    headers.set('etag', etag);
    headers.set('cache-control', 'private, no-cache');
    if (!matches(request.headers.get('if-none-match'), etag)) {
      return new Response(body, { status: 200, headers });
    }

    headers.delete('content-type');
    headers.delete('content-length');
    return new Response(null, { status: 304, headers });
  };
