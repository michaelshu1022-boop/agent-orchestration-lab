/**
 * Vue-Proxy-safe deep clone utility for plain JSON-serializable orchestration data.
 * Avoids `DOMException: DataCloneError` thrown by native `structuredClone` on Vue `reactive()` proxies.
 */
export function deepClone<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value
  }
  return JSON.parse(JSON.stringify(value)) as T
}
