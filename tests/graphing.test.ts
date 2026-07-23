// @vitest-environment jsdom
/* eslint-disable no-console */
import { beforeAll, describe, expect, test } from 'vitest'
import {
  getLineGraph,
  getStackedAreaGraph,
  getMemoryGraph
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
      label: 'Network I/O Read (MB)',
      axisColor,
      maxSamples: 5,
      line: {
        label: 'Read',
        color: '#be4d25',
        points: networkReadX
      }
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
