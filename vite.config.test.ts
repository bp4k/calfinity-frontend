import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'vite'
import { expect, it } from 'vitest'

it.each([
  '/api/v1/me?check=1',
  '/oauth2/authorization/common-idp',
  '/login/oauth2/code/common-idp?code=test',
])('proxies backend path %s and request headers', async (path) => {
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
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      headers: { Authorization: 'Bearer test-token' },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      path,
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
