import { z } from "zod"

export interface ClientConfig {
  clientVersion: string
  hl: string
  gl: string
  visitorData?: string
  /** Present when the page belongs to a signed-in viewer. */
  account?: Account
}

export interface Account {
  /** The signed-in account's index among the accounts in this browser (`x-goog-authuser`). */
  sessionIndex: string
  /** Set when the viewer acts as a brand account (`x-goog-pageid`). */
  pageId?: string
}

const FALLBACK_CLIENT_VERSION = "2.20261206.00.00"

/** Reads the web client's version and locale from the `ytcfg.set(...)` calls in YouTube's HTML. */
export function readClientConfig(source: string): ClientConfig | null {
  const version = source.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1]
  if (!version) return null
  return {
    clientVersion: version,
    hl: source.match(/"INNERTUBE_CONTEXT_HL":"([^"]+)"/)?.[1] ?? "en",
    gl: source.match(/"INNERTUBE_CONTEXT_GL":"([^"]+)"/)?.[1] ?? "US",
    visitorData: source.match(/"VISITOR_DATA":"([^"]+)"/)?.[1],
    account: readAccount(source),
  }
}

function readAccount(source: string): Account | undefined {
  if (!/"LOGGED_IN":true/.test(source)) return undefined
  return {
    sessionIndex: source.match(/"SESSION_INDEX":"?(\d+)/)?.[1] ?? "0",
    pageId: source.match(/"DELEGATED_SESSION_ID":"([^"]+)"/)?.[1],
  }
}

/** Reads a cookie from a `document.cookie` string. */
function readCookie(cookies: string, name: string) {
  for (const part of cookies.split(";")) {
    const [key, ...value] = part.trim().split("=")
    if (key === name) return value.join("=")
  }
  return undefined
}

async function sha1Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/**
 * Builds the `authorization` header youtube.com sends with signed-in API calls:
 * a SHA-1 of the time, the SAPISID cookie and the origin, once per cookie variant.
 * Returns null when the cookies aren't there, for example after signing out.
 */
export async function sessionAuthorization(cookies: string, origin: string, now = Date.now()) {
  const timestamp = String(Math.round(now / 1000))
  const schemes: [string, string | undefined][] = [
    ["SAPISIDHASH", readCookie(cookies, "SAPISID") ?? readCookie(cookies, "__Secure-3PAPISID")],
    ["SAPISID1PHASH", readCookie(cookies, "__Secure-1PAPISID")],
    ["SAPISID3PHASH", readCookie(cookies, "__Secure-3PAPISID")],
  ]
  const parts: string[] = []
  for (const [scheme, sid] of schemes) {
    if (!sid) continue
    parts.push(`${scheme} ${timestamp}_${await sha1Hex(`${timestamp} ${sid} ${origin}`)}`)
  }
  return parts.length > 0 ? parts.join(" ") : null
}

/** Finds the client config in the inline scripts of the current YouTube document. */
export function readClientConfigFromDocument(doc: Document): ClientConfig {
  for (const script of Array.from(doc.querySelectorAll("script:not([src])"))) {
    const text = script.textContent ?? ""
    if (!text.includes("INNERTUBE_CLIENT_VERSION")) continue
    const config = readClientConfig(text)
    if (config) return config
  }
  return {
    clientVersion: FALLBACK_CLIENT_VERSION,
    hl: doc.documentElement.lang.split("-")[0] || "en",
    gl: "US",
  }
}

const errorSchema = z.object({
  error: z.object({ message: z.string().optional(), code: z.number().optional() }),
})

export class InnertubeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = "InnertubeError"
  }
}

type Fetcher = (input: string, init: RequestInit) => Promise<Response>

export interface SignedIn {
  account: Account
  authorization: string
}

/**
 * Calls the JSON API that youtube.com itself uses (`/youtubei/v1/*`).
 * Requests are anonymous (`credentials: "omit"`) and return what a signed-out
 * visitor would see, unless the caller passes `signedIn` for an action the
 * viewer asked for, such as liking a comment.
 */
export class InnertubeClient {
  constructor(
    private readonly config: ClientConfig,
    private readonly origin = "https://www.youtube.com",
    private readonly fetcher: Fetcher = (input, init) => fetch(input, init),
  ) {}

  get account() {
    return this.config.account
  }

  async post(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal, signedIn?: SignedIn) {
    const { clientVersion, hl, gl, visitorData } = this.config
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-youtube-client-name": "1",
      "x-youtube-client-version": clientVersion,
    }
    if (visitorData) headers["x-goog-visitor-id"] = visitorData
    if (signedIn) {
      headers.authorization = signedIn.authorization
      headers["x-origin"] = this.origin
      headers["x-goog-authuser"] = signedIn.account.sessionIndex
      headers["x-youtube-bootstrap-logged-in"] = "true"
      if (signedIn.account.pageId) headers["x-goog-pageid"] = signedIn.account.pageId
    }
    const response = await this.fetcher(`${this.origin}/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: "POST",
      credentials: signedIn ? "include" : "omit",
      headers,
      signal,
      body: JSON.stringify({
        context: { client: { clientName: "WEB", clientVersion, hl, gl, visitorData } },
        ...body,
      }),
    })
    const json: unknown = await response.json()
    const failure = errorSchema.safeParse(json)
    if (!response.ok || failure.success) {
      const message = failure.success ? failure.data.error.message : undefined
      throw new InnertubeError(message ?? `YouTube returned ${response.status} for ${endpoint}`, response.status)
    }
    return json
  }
}
