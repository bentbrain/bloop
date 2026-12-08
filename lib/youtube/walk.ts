export type JsonRecord = Record<string, unknown>

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Yields every value stored under `key` anywhere inside a parsed JSON tree.
 * YouTube moves renderers around between releases, so parsers look renderers
 * up by name instead of by full path.
 */
export function* findValues(root: unknown, key: string): Generator<unknown> {
  const stack: unknown[] = [root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i])
      continue
    }
    if (!isRecord(node)) continue
    const entries = Object.entries(node)
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]
      if (!entry) continue
      const [name, value] = entry
      if (name === key) yield value
      stack.push(value)
    }
  }
}

/** Extracts the first balanced JSON object that follows `marker` in a script or HTML string. */
export function extractJsonObject(source: string, marker: string): unknown {
  const markerIndex = source.indexOf(marker)
  if (markerIndex < 0) return null
  const start = source.indexOf("{", markerIndex + marker.length)
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < source.length; i++) {
    const char = source[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === "{") depth++
    else if (char === "}") {
      depth--
      if (depth === 0) {
        try {
          const parsed: unknown = JSON.parse(source.slice(start, i + 1))
          return parsed
        } catch {
          return null
        }
      }
    }
  }
  return null
}
