import * as SecureStore from 'expo-secure-store'

const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }
const CHUNK = 1800

function countKey(key: string) {
  return `${key}.n`
}

function partKey(key: string, index: number) {
  return `${key}.${index}`
}

export const kv = {
  async getItem(key: string) {
    const countRaw = await SecureStore.getItemAsync(countKey(key), options)
    if (!countRaw) return null
    const count = Number(countRaw)
    if (!Number.isFinite(count) || count <= 0) return null
    let value = ''
    for (let index = 0; index < count; index += 1) {
      const part = await SecureStore.getItemAsync(partKey(key, index), options)
      if (part == null) return null
      value += part
    }
    return value
  },
  async setItem(key: string, value: string) {
    const chunks = value.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`, 'g')) ?? []
    const previous = Number((await SecureStore.getItemAsync(countKey(key), options)) ?? '0')
    for (let index = 0; index < chunks.length; index += 1) {
      await SecureStore.setItemAsync(partKey(key, index), chunks[index] ?? '', options)
    }
    for (let index = chunks.length; index < previous; index += 1) {
      await SecureStore.deleteItemAsync(partKey(key, index), options)
    }
    await SecureStore.setItemAsync(countKey(key), String(chunks.length), options)
  },
  async removeItem(key: string) {
    const previous = Number((await SecureStore.getItemAsync(countKey(key), options)) ?? '0')
    for (let index = 0; index < previous; index += 1) {
      await SecureStore.deleteItemAsync(partKey(key, index), options)
    }
    await SecureStore.deleteItemAsync(countKey(key), options)
  },
}
