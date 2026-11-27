import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'vite'
import { expect, it } from 'vitest'

it('proxies versioned API paths, query strings, and bearer headers to the configured backend', async () => {
  const backend = createHttpServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(
      JSON.stringify({
        path: request.url,
        authorization: request.headers.authorization,
      }),
    )
  })
  await new Promise<void>((resolve, reject) => {
    backend.once('error', reject)
    backend.listen(0, '127.0.0.1', resolve)
  })
  const previousTarget = process.env.API_PROXY_TARGET
  process.env.API_PROXY_TARGET = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`
  let vite: Awaited<ReturnType<typeof createServer>> | undefined
  try {
    vite = await createServer({
      server: { host: '127.0.0.1', port: 0, hmr: false },
    })
    await vite.listen()
    const port = (vite.httpServer!.address() as AddressInfo).port
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/me?check=1`, {
      headers: { Authorization: 'Bearer test-token' },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      path: '/api/v1/me?check=1',
      authorization: 'Bearer test-token',
    })
  } finally {
    if (previousTarget === undefined) delete process.env.API_PROXY_TARGET
    else process.env.API_PROXY_TARGET = previousTarget
    await vite?.close()
    await new Promise<void>((resolve, reject) =>
      backend.close((error) => (error ? reject(error) : resolve())),
    )
  }
})
