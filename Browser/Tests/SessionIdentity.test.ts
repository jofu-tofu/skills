import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile, type ChildProcess } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// On Windows, Bun can inherit a listening socket from the test process. Launch
// before bind so that a stopped fixture really does release its port.
const cliUrl = new URL('../Tools/Browse.ts', import.meta.url)
const runAfterReady = [
  "await new Promise(resolve => process.stdin.once('data', resolve))",
  "process.argv[2] = 'stop'",
  "await import(" + JSON.stringify(cliUrl.href) + ")"
].join('\n')

test('stop controls the recorded session and rejects foreign or malformed health responses', { timeout: 48000 }, async () => {
  for (const mode of ['owned', 'foreign', 'invalid', 'stop-error', 'still-running']) {
    let stops = 0
    const dir = await mkdtemp(join(tmpdir(), 'browser-identity-'))
    const server = createServer((req, res) => {
      res.setHeader('content-type', 'application/json')
      if (req.url === '/stop') {
        stops++
        if (mode === 'stop-error') res.statusCode = 503
        res.end(JSON.stringify({ success: true, data: { stopped: true } }))
        if (mode === 'owned') setImmediate(() => { server.closeAllConnections(); server.close() })
      } else {
        res.end(mode === 'invalid' ? 'not-json' : JSON.stringify({ success: true, data: {
          status: 'ok', sessionId: mode === 'foreign' ? 'foreign-id' : 'owned-id'
        } }))
      }
    })
    let cli: ChildProcess | undefined
    try {
      const completion = new Promise<{ error: Error | null; stdout: string; stderr: string }>(resolve => {
        cli = execFile(process.execPath, ['-e', runAfterReady], {
          env: { ...process.env, TEMP: dir, TMP: dir, TMPDIR: dir }, timeout: 8000, windowsHide: true
        }, (error, stdout, stderr) => resolve({ error, stdout, stderr }))
      })
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
      const address = server.address() as { port: number }
      await writeFile(join(dir, 'browser-session.json'), JSON.stringify({
        pid: 999999, port: address.port, sessionId: 'owned-id', startedAt: new Date().toISOString(), headless: true, url: 'about:blank'
      }))
      cli?.stdin?.end('ready')
      const result = await completion
      if (mode === 'owned') {
        assert.match(result.stdout, /Session stopped/)
      } else {
        const expectedError = mode === 'still-running' ? /Stop is unconfirmed/
          : mode === 'stop-error' ? /Stop failed: HTTP 503/
          : /session identity mismatch/
        assert.match(result.stdout + result.stderr, expectedError)
        const state = JSON.parse(await readFile(join(dir, 'browser-session.json'), 'utf8'))
        assert.equal(state.sessionId, 'owned-id', mode)
        assert.ok(!result.stdout.includes('Session stopped'), mode)
      }
      assert.equal(result.error === null, mode === 'owned', result.stdout + result.stderr)
      assert.equal(stops, mode === 'owned' || mode === 'stop-error' || mode === 'still-running' ? 1 : 0, mode)
    } finally {
      if (cli?.exitCode === null && cli.signalCode === null) cli.kill()
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(dir, { recursive: true, force: true })
    }
  }
})
