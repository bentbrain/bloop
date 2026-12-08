/**
 * Chrome's built-in Prompt API (Gemini Nano). Chrome 138+ exposes it to
 * extensions. Older builds use `inputQuota`/`inputUsage`, newer ones use
 * `contextWindow`/`contextUsage`, so both are optional here.
 */
type LanguageModelAvailability = "unavailable" | "downloadable" | "downloading" | "available"

interface LanguageModelMessage {
  role: "system" | "user" | "assistant"
  content: string
}

interface LanguageModelExpected {
  type: "text"
  languages?: string[]
}

interface LanguageModelDownloadProgressEvent extends Event {
  loaded: number
}

interface LanguageModelMonitor extends EventTarget {
  addEventListener(
    type: "downloadprogress",
    listener: (event: LanguageModelDownloadProgressEvent) => void,
  ): void
}

interface LanguageModelCreateOptions {
  initialPrompts?: LanguageModelMessage[]
  expectedInputs?: LanguageModelExpected[]
  expectedOutputs?: LanguageModelExpected[]
  signal?: AbortSignal
  monitor?: (monitor: LanguageModelMonitor) => void
}

interface LanguageModelPromptOptions {
  responseConstraint?: object
  signal?: AbortSignal
}

interface LanguageModelSession {
  prompt(input: string, options?: LanguageModelPromptOptions): Promise<string>
  clone(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>
  destroy(): void
  contextWindow?: number
  contextUsage?: number
  inputQuota?: number
  inputUsage?: number
}

interface LanguageModelStatic {
  availability(options?: {
    expectedInputs?: LanguageModelExpected[]
    expectedOutputs?: LanguageModelExpected[]
  }): Promise<LanguageModelAvailability>
  create(options?: LanguageModelCreateOptions): Promise<LanguageModelSession>
}

declare var LanguageModel: LanguageModelStatic | undefined
