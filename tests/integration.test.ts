// @vitest-environment node
/* eslint-disable no-console */
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { ChildProcess, spawn } from 'child_process'
import http from 'http'
import path from 'path'
import {
  getStackedAreaGraph,
  getMemoryGraph
} from '../src/graphing'
import { JSDOM } from 'jsdom'
import type { default as MermaidType } from 'mermaid'
import { assertValidMermaid } from './test-utils'

let mermaid: typeof MermaidType

// Use a non-default port to avoid clashing with a real stat collector.
const PORT = 19777

function httpGet(urlPath: string): Promise<any> {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${PORT}${urlPath}`, res => {
        let data = ''
        res.on('data', (chunk: string) => (data += chunk))
        res.on('end', () => {
          try {
            resolve(JSON.parse(data))
          } catch {
            resolve(data)
          }
        })
      })
      .on('error', reject)
  })
}

function httpPost(urlPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: urlPath,
        method: 'POST'
      },
      res => {
        res.resume()
        res.on('end', resolve)
      }
    )
    req.on('error', reject)
    req.end()
  })
}

async function waitForServer(maxAttempts: number = 30): Promise<void> {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      await httpGet('/cpu')
      return // server is up
    } catch {
      await new Promise(r => setTimeout(r, 500))
    }
  }
  throw new Error('Stat collector worker did not start in time')
}

describe('integration', () => {
  let worker: ChildProcess | null = null

  beforeAll(async () => {
    // Set up DOM environment for mermaid.parse() before importing mermaid
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>')
    ;(global as any).window = dom.window
    ;(global as any).document = dom.window.document

    const mermaidModule = await import('mermaid')
    mermaid = mermaidModule.default
    mermaid.initialize({ startOnLoad: false })

    const workerPath = path.join(__dirname, '..', 'dist', 'scw', 'index.js')
    worker = spawn('node', [workerPath], {
      detached: false,
      stdio: 'ignore',
      env: {
        ...process.env,
        WORKFLOW_TELEMETRY_SERVER_PORT: `${PORT}`,
        WORKFLOW_TELEMETRY_STAT_FREQ: '1000' // collect every 1s for fast test
      }
    })

    await waitForServer()

    // Trigger one collection now so we have at least one data point.
    await httpPost('/collect')
    // Wait for the scheduled timer to fire at least once.
    await new Promise(r => setTimeout(r, 1500))
    // Trigger a final collection.
    await httpPost('/collect')
  }, 30000)

  afterAll(() => {
    if (worker) {
      worker.kill('SIGKILL')
    }
  })

  test('should produce valid Mermaid output from real CPU stats', async () => {
    const cpuStats: { time: number; userLoad: number; systemLoad: number }[] =
      await httpGet('/cpu')

    expect(cpuStats.length).toBeGreaterThan(0)

    const userPoints = cpuStats.map(s => ({
      x: s.time,
      y: s.userLoad > 0 ? s.userLoad : 0
    }))
    const sysPoints = cpuStats.map(s => ({
      x: s.time,
      y: s.systemLoad > 0 ? s.systemLoad : 0
    }))

    const result = await getStackedAreaGraph({
      label: 'CPU Load (%)',
      axisColor: '#000000',
      areas: [
        { label: 'User Load', color: '#e41a1c99', points: userPoints },
        { label: 'System Load', color: '#ff7f0099', points: sysPoints }
      ]
    })

    expect(result.length).toBeGreaterThan(100)
    expect(result.length).toBeLessThan(65000)
    await assertValidMermaid(mermaid, result)
  })

  test('should produce valid Mermaid output from real memory stats', async () => {
    const memStats: {
      time: number
      activeMemoryMb: number
      totalMemoryMb: number
      swapTotalMb: number
    }[] = await httpGet('/memory')

    expect(memStats.length).toBeGreaterThan(0)

    const usedPoints = memStats.map(s => ({
      x: s.time,
      y: s.activeMemoryMb > 0 ? s.activeMemoryMb : 0
    }))

    const last = memStats[memStats.length - 1]
    const totalRamMb = last.totalMemoryMb || 0
    const totalRamPlusSwapMb =
      (last.totalMemoryMb || 0) + (last.swapTotalMb || 0)

    const result = await getMemoryGraph({
      label: 'Memory Usage (MB)',
      axisColor: '#000000',
      startTime: memStats[0].time,
      endTime: last.time,
      totalRamMb,
      totalRamPlusSwapMb,
      usedPoints
    })

    expect(result.length).toBeGreaterThan(100)
    expect(result.length).toBeLessThan(65000)
    await assertValidMermaid(mermaid, result)
  })
})
