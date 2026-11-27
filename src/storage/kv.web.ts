const memory = new Map<string, string>()

function browserStorage() {
  if (typeof localStorage === 'undefined') return null
  return localStorage
}

export const kv = {
  async getItem(key: string) {
    const storage = browserStorage()
    if (!storage) return memory.get(key) ?? null
    return storage.getItem(key)
  },
  async setItem(key: string, value: string) {
    const storage = browserStorage()
    if (!storage) {
      memory.set(key, value)
      return
    }
    storage.setItem(key, value)
  },
  async removeItem(key: string) {
    const storage = browserStorage()
    if (!storage) {
      memory.delete(key)
      return
    }
    storage.removeItem(key)
  },
}
