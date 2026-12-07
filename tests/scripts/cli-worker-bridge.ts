import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { parentPort, workerData } from 'node:worker_threads'
import type { Readable } from 'node:stream'

const { sab, workerPath } = workerData as { sab: SharedArrayBuffer; workerPath: string }
const control = new Int32Array(sab, 0, 2)
const data = new Uint8Array(sab, 8)

const child = spawn(process.execPath, [workerPath], {
  stdio: ['pipe', 'ignore', 'ignore', 'pipe']
})
const stdin = child.stdin!
stdin.on('error', () => {})
const responses = createInterface({ input: child.stdio[3] as Readable, crlfDelay: Infinity })
const iterator = responses[Symbol.asyncIterator]()

function sendResult(status: number, text: string) {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= data.byteLength) {
    data.set(bytes)
    Atomics.store(control, 1, bytes.length)
    Atomics.store(control, 0, status)
  } else {
    const overflow = join(tmpdir(), `bstack-worker-${randomUUID()}.json`)
    writeFileSync(overflow, bytes)
    const pathBytes = Buffer.from(overflow, 'utf8')
    data.set(pathBytes)
    Atomics.store(control, 1, pathBytes.length)
    Atomics.store(control, 0, 2)
  }
  Atomics.notify(control, 0)
}

parentPort!.on('message', async message => {
  if (message === 'shutdown') {
    stdin.end()
    child.kill('SIGTERM')
    const timer = setTimeout(() => process.exit(0), 200)
    timer.unref()
    child.once('exit', () => process.exit(0))
    return
  }
  try {
    await new Promise<void>((resolve, reject) => {
      stdin.write(JSON.stringify(message) + '\n', error => (error ? reject(error) : resolve()))
    })
    const next = await iterator.next()
    if (next.done) {
      sendResult(3, 'CLI worker exited unexpectedly')
    } else {
      sendResult(1, next.value)
    }
  } catch (error) {
    sendResult(3, (error as Error).message)
  }
})
