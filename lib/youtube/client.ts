import { z } from "zod"

export interface ClientConfig {
  clientVersion: string
  hl: string
  gl: string
  visitorData?: string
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
  }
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

/**
 * Calls the JSON API that youtube.com itself uses (`/youtubei/v1/*`).
 * Requests are anonymous (`credentials: "omit"`), so they return what a
 * signed-out visitor would see and never act on the viewer's account.
 */
export class InnertubeClient {
  constructor(
    private readonly config: ClientConfig,
    private readonly origin = "https://www.youtube.com",
    private readonly fetcher: Fetcher = (input, init) => fetch(input, init),
  ) {}

  async post(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal) {
    const { clientVersion, hl, gl, visitorData } = this.config
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-youtube-client-name": "1",
      "x-youtube-client-version": clientVersion,
    }
    if (visitorData) headers["x-goog-visitor-id"] = visitorData
    const response = await this.fetcher(`${this.origin}/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: "POST",
      credentials: "omit",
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
