import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const v1 = {
  isAuthed: vi.fn(() => true),
  getUserId: vi.fn(() => 'user_1'),
  listAccounts: vi.fn(async () => ({ data: [] })),
  getAccount: vi.fn(async () => ({ id: 'a1' })),
  offboardBrokerConnection: vi.fn(async () => ({ ok: true })),
}
const instance = { v1, openPortal: vi.fn(async () => undefined) }
const init = vi.fn(async () => instance)

vi.mock('@finatic/client', () => ({ FinaticConnect: { init } }))

function tokenResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => 'boom',
  } as unknown as Response
}

async function freshSdk() {
  vi.resetModules()
  return import('./src/sdk')
}

describe('sdk token flow (mocked network + SDK)', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    })
    vi.stubGlobal('window', {})
    init.mockClear()
    instance.openPortal.mockClear()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is uninitialised and rejects calls before init', async () => {
    const sdk = await freshSdk()
    expect(sdk.getSDK()).toBeNull()
    expect(sdk.isSDKInitialized()).toBe(false)
    expect(sdk.isAuthenticated()).toBe(false)
    expect(sdk.getUserId()).toBeNull()
    await expect(sdk.listAccounts()).rejects.toThrow(/not initialized/)
    await expect(sdk.getAccount('a')).rejects.toThrow(/not initialized/)
    await expect(sdk.openPortal()).rejects.toThrow(/not initialized/)
    await expect(sdk.offboardSelectedBrokerConnection('u', 'a')).rejects.toThrow(/not initialized/)
  })

  it('mints a one-time token from the dev server, never an API key, and inits once', async () => {
    const fetchMock = vi.fn(async () =>
      tokenResponse({ success: { data: { one_time_token: 'ott_1' } } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    store.set('finatic_user_id', 'user_stored')
    const sdk = await freshSdk()

    expect(await sdk.initializeSDK()).toBe(instance)
    expect(await sdk.initializeSDK()).toBe(instance)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]).toEqual([
      '/api/finatic/token',
      expect.objectContaining({ method: 'POST' }),
    ])
    expect(init).toHaveBeenCalledTimes(1)
    expect(init.mock.calls[0][0]).toBe('ott_1')
    expect(init.mock.calls[0][1]).toBe('user_stored')
    expect(sdk.isSDKInitialized()).toBe(true)
    expect(sdk.isAuthenticated()).toBe(true)
    expect(sdk.getUserId()).toBe('user_1')
  })

  it('accepts the flat token response shape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => tokenResponse({ data: { one_time_token: 'ott_2' } })))
    const sdk = await freshSdk()
    await sdk.initializeSDK()
    expect(init.mock.calls[0][0]).toBe('ott_2')
    expect(init.mock.calls[0][1]).toBeUndefined()
  })

  it('fails clearly on a non-OK token response or a missing token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => tokenResponse({}, false, 502)))
    await expect((await freshSdk()).initializeSDK()).rejects.toThrow(/Failed to get token: 502 boom/)
    vi.stubGlobal('fetch', vi.fn(async () => tokenResponse({ data: {} })))
    await expect((await freshSdk()).initializeSDK()).rejects.toThrow(/No token found/)
    expect(init).not.toHaveBeenCalled()
  })

  it('stores the user id on portal success and forwards options', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => tokenResponse({ data: { one_time_token: 't' } })))
    const sdk = await freshSdk()
    await sdk.initializeSDK()
    const onSuccess = vi.fn()
    await sdk.openPortal({ onSuccess, brokers: ['alpaca'], mode: 'dark' })

    const passed = instance.openPortal.mock.calls[0][0] as any
    expect(passed.brokers).toEqual(['alpaca'])
    expect(passed.mode).toBe('dark')
    passed.onSuccess('user_new')
    expect(store.get('finatic_user_id')).toBe('user_new')
    expect(onSuccess).toHaveBeenCalledWith('user_new')
  })

  it('passes sandbox environment and a fresh idempotency key on offboard', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => tokenResponse({ data: { one_time_token: 't' } })))
    const sdk = await freshSdk()
    await sdk.initializeSDK()
    await sdk.listAccounts()
    await sdk.getAccount('a1')
    await sdk.offboardSelectedBrokerConnection('u1', 'a1')
    expect(v1.listAccounts).toHaveBeenCalledWith({ includeSyncStatus: true }, { environment: 'sandbox' })
    expect(v1.getAccount).toHaveBeenCalledWith('a1', { environment: 'sandbox' })
    const [body, opts] = v1.offboardBrokerConnection.mock.calls[0] as any
    expect(body).toMatchObject({ userId: 'u1', accountId: 'a1' })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
    expect(opts).toEqual({ environment: 'sandbox' })
  })

  it('tolerates a throwing localStorage', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    })
    vi.stubGlobal('fetch', vi.fn(async () => tokenResponse({ data: { one_time_token: 't' } })))
    const sdk = await freshSdk()
    await sdk.initializeSDK()
    await sdk.openPortal()
    ;(instance.openPortal.mock.calls[0][0] as any).onSuccess('u')
  })
})
