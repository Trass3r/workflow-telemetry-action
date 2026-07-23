// @vitest-environment jsdom
/* eslint-disable no-console */
import { beforeAll, describe, expect, test } from 'vitest'
import {
  getLineGraph,
  getStackedAreaGraph,
  getMemoryGraph,
  subSample
} from '../src/graphing'
import { faker } from '@faker-js/faker'
import mermaid from 'mermaid'
import { assertValidMermaid } from './test-utils'

const BLACK = '#000000'

const arrayRange = (start: number, stop: number, step = 1): number[] =>
  Array.from(
    { length: (stop - start) / step + 1 },
    (_, index) => start + index * step
  )

beforeAll(() => {
  faker.seed(123)
  faker.setDefaultRefDate(new Date('2024-01-01T00:00:00.000Z'))
  mermaid.initialize({ startOnLoad: false })
})

describe('subSample (min-max decimation)', () => {
  test('should preserve spikes and valleys', () => {
    // 50 points: gradually increasing baseline with injected extremes.
    const points: { x: number; y: number }[] = []
    for (let i = 0; i < 50; i++) {
      points.push({ x: i * 1000, y: 50 + i })
    }
    points[10] = { x: 10_000, y: 999 } // tall spike
    points[30] = { x: 30_000, y: -500 } // deep valley

    const result = subSample(points, 10)

    const yValues = result.map(p => p.y)
    expect(Math.max(...yValues)).toBe(999) // spike preserved
    expect(Math.min(...yValues)).toBe(-500) // valley preserved

    // First and last points always present.
    expect(result[0].y).toBe(50)
    expect(result[result.length - 1].y).toBe(99)

    // Temporal order maintained.
    for (let i = 1; i < result.length; i++) {
      expect(result[i].x).toBeGreaterThan(result[i - 1].x)
    }
  })

  test('should return all points when under maxSamples', () => {
    const points = [
      { x: 0, y: 1 },
      { x: 1, y: 2 },
      { x: 2, y: 3 }
    ]
    expect(subSample(points, 10)).toEqual(points)
  })

  test('should collapse flat data to exactly first + last', () => {
    const points = Array.from({ length: 100 }, (_, i) => ({
      x: i * 1000,
      y: 42
    }))
    const result = subSample(points, 10)
    // Flat data only needs two points for a horizontal line.
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({ x: 0, y: 42 })
    expect(result[1]).toEqual({ x: 99_000, y: 42 })
  })

  test('should maintain correct order with alternating min/max', () => {
    // Zigzag data where each bucket has distinct min and max.
    const points = Array.from({ length: 100 }, (_, i) => ({
      x: i * 1000,
      y: i % 2 === 0 ? i * 2 : -i * 2
    }))
    const result = subSample(points, 50)
    for (let i = 1; i < result.length; i++) {
      expect(result[i].x).toBeGreaterThan(result[i - 1].x)
    }
  })
})

describe('getLineGraph', () => {
  test('getLineGraph should return a graph response', async () => {
    const axisColor = BLACK

    const startingTimestamp = faker.date.recent().getTime()

    const range = arrayRange(1, 99)

    const networkReadX = range.map(n => ({
      x: n * 1000 + startingTimestamp,
      y: faker.number.int({ min: 1, max: 100 })
    }))

    const result = await getLineGraph({
      label: 'Network I/O (MB)',
      maxSamples: 5,
      lines: [
        {
          label: 'Read',
          color: '#4daf4a',
          points: networkReadX
        }
      ]
    })

    expect(result.length).toBeGreaterThan(100) // Not empty
    expect(result.length).toBeLessThan(65000) // 65k

    expect(result).toMatchSnapshot()

    await assertValidMermaid(mermaid, result)
  })
})

describe('getMemoryGraph', () => {
  test('getMemoryGraph should return a graph response', async () => {
    const startingTimestamp = faker.date.recent().getTime()
    const range = arrayRange(1, 99)

    const usedPoints = range.map(n => ({
      x: n * 1000 + startingTimestamp,
      y: faker.number.int({ min: 100, max: 8000 })
    }))

    const result = await getMemoryGraph({
      label: 'Memory Usage (MB)',
      axisColor: BLACK,
      maxSamples: 5,
      startTime: usedPoints[0].x,
      endTime: usedPoints[usedPoints.length - 1].x,
      totalRamMb: 15983.23,
      totalRamPlusSwapMb: 81919.23,
      usedPoints
    })

    expect(result.length).toBeGreaterThan(100)
    expect(result.length).toBeLessThan(65000)

    expect(result).toMatchSnapshot()

    await assertValidMermaid(mermaid, result)
  })
})

describe('getStackedAreaGraph', () => {
  test('getStackedAreaGraph should return a graph response', async () => {
    const axisColor = BLACK

    const startingTimestamp = faker.date.recent().getTime()

    const range = arrayRange(1, 99)

    const userLoadX = range.map(n => ({
      x: n * 1000 + startingTimestamp,
      y: faker.number.int({ min: 1, max: 100 })
    }))

    const systemLoadX = range.map(n => ({
      x: n * 1000 + startingTimestamp,
      y: 100 - userLoadX.at(n - 1)!.y
    }))

    const result = await getStackedAreaGraph({
      label: 'CPU Load (%)',
      axisColor,
      maxSamples: 5,
      areas: [
        {
          label: 'User Load',
          color: '#e41a1c99',
          points: userLoadX
        },
        {
          label: 'System Load',
          color: '#ff7f0099',
          points: systemLoadX
        }
      ]
    })

    expect(result.length).toBeGreaterThan(100) // Not empty
    expect(result.length).toBeLessThan(65000) // 65k

    expect(result).toMatchSnapshot()

    await assertValidMermaid(mermaid, result)
  })
})
