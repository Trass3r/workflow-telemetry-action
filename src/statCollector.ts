import { ChildProcess, spawn } from 'child_process'
import path from 'path'
import axios from 'axios'
import * as core from '@actions/core'
import {
  CPUStats,
  DiskSizeStats,
  DiskStats,
  MemoryStats,
  NetworkStats,
  ProcessedCPUStats,
  ProcessedDiskSizeStats,
  ProcessedDiskStats,
  ProcessedMemoryStats,
  ProcessedNetworkStats,
  ProcessedStats,
  WorkflowJobType
} from './interfaces'
import * as logger from './logger'
import { getLineGraph, getMemoryGraph, getStackedAreaGraph } from './graphing'

const STAT_SERVER_PORT = 7777

const BLACK = '#000000'
const WHITE = '#FFFFFF'

async function triggerStatCollect(): Promise<void> {
  logger.debug('Triggering stat collect ...')
  const response = await axios.post(
    `http://localhost:${STAT_SERVER_PORT}/collect`
  )
  if (logger.isDebugEnabled()) {
    logger.debug(`Triggered stat collect: ${JSON.stringify(response.data)}`)
  }
}

async function reportWorkflowMetrics(): Promise<string> {
  const theme: string = core.getInput('theme', { required: false })
  const axisColor = theme === 'dark' ? WHITE : BLACK

  const { totalLoadX, systemLoadX } = await getCPUStats()
  const { networkReadX, networkWriteX } = await getNetworkStats()
  const { diskReadX, diskWriteX } = await getDiskStats()
  const { diskTotalX, diskUsedX } = await getDiskSizeStats()

  // CPU: Total load + Kernel load as a simple multi-line graph
  const cpuLoadContent =
    totalLoadX && totalLoadX.length && systemLoadX && systemLoadX.length
      ? await getLineGraph({
          label: 'CPU Load (%)',
          lines: [
            { label: 'Total', color: '#e41a1c', points: totalLoadX },
            { label: 'Kernel', color: '#377eb8', points: systemLoadX }
          ]
        })
      : null

  const memoryStats = await getMemoryStats()
  const {
    activeMemoryX,
    totalRamMb,
    totalRamPlusSwapMb,
    memoryStartTime,
    memoryEndTime
  } = memoryStats

  const memoryUsageContent = activeMemoryX.length
    ? await getMemoryGraph({
        label: 'Memory Usage (MB)',
        axisColor,
        startTime: memoryStartTime ?? Date.now(),
        endTime: memoryEndTime ?? Date.now(),
        totalRamMb,
        totalRamPlusSwapMb,
        usedPoints: activeMemoryX
      })
    : null

  // Network I/O: merged read + write into one plot
  const networkIOContent =
    networkReadX && networkReadX.length && networkWriteX && networkWriteX.length
      ? await getLineGraph({
          label: 'Network I/O (MB)',
          lines: [
            { label: 'Read', color: '#4daf4a', points: networkReadX },
            { label: 'Write', color: '#984ea3', points: networkWriteX }
          ]
        })
      : null

  // Disk I/O: merged read + write into one plot
  const diskIOContent =
    diskReadX && diskReadX.length && diskWriteX && diskWriteX.length
      ? await getLineGraph({
          label: 'Disk I/O (MB)',
          lines: [
            { label: 'Read', color: '#ff7f00', points: diskReadX },
            { label: 'Write', color: '#a65628', points: diskWriteX }
          ]
        })
      : null

  // Disk Size: combined total + used as a simple multi-line graph
  const diskSizeUsageContent =
    diskUsedX && diskUsedX.length && diskTotalX && diskTotalX.length
      ? await getLineGraph({
          label: 'Disk Usage (MB)',
          lines: [
            { label: 'Total', color: '#377eb8', points: diskTotalX },
            { label: 'Used', color: '#e41a1c', points: diskUsedX }
          ]
        })
      : null

  const postContentItems: string[] = []
  if (cpuLoadContent) {
    postContentItems.push('### CPU Metrics', '', cpuLoadContent, '')
  }
  if (memoryUsageContent) {
    postContentItems.push('### Memory Metrics', '', memoryUsageContent, '')
  }
  if (networkIOContent || diskIOContent) {
    postContentItems.push('### IO Metrics', '')
  }
  if (networkIOContent) {
    postContentItems.push('#### Network I/O', '', networkIOContent, '')
  }
  if (diskIOContent) {
    postContentItems.push('#### Disk I/O', '', diskIOContent, '')
  }
  if (diskSizeUsageContent) {
    postContentItems.push('### Disk Size Metrics', '', diskSizeUsageContent, '')
  }

  return postContentItems.join('\n')
}

async function getCPUStats(): Promise<ProcessedCPUStats> {
  const totalLoadX: ProcessedStats[] = []
  const systemLoadX: ProcessedStats[] = []

  logger.debug('Getting CPU stats ...')
  const response = await axios.get(`http://localhost:${STAT_SERVER_PORT}/cpu`)
  if (logger.isDebugEnabled()) {
    logger.debug(`Got CPU stats: ${JSON.stringify(response.data)}`)
  }

  response.data.forEach((element: CPUStats) => {
    totalLoadX.push({
      x: element.time,
      y: element.totalLoad && element.totalLoad > 0 ? element.totalLoad : 0
    })

    systemLoadX.push({
      x: element.time,
      y: element.systemLoad && element.systemLoad > 0 ? element.systemLoad : 0
    })
  })

  return { totalLoadX, systemLoadX }
}

async function getMemoryStats(): Promise<{
  activeMemoryX: ProcessedStats[]
  totalRamMb: number
  totalRamPlusSwapMb: number
  memoryStartTime: number | null
  memoryEndTime: number | null
}> {
  const activeMemoryX: ProcessedStats[] = []
  const totalRamMb = NaN
  const totalRamPlusSwapMb = NaN
  let memoryStartTime: number | null = null
  let memoryEndTime: number | null = null

  logger.debug('Getting memory stats ...')
  const response = await axios.get(
    `http://localhost:${STAT_SERVER_PORT}/memory`
  )
  if (logger.isDebugEnabled()) {
    logger.debug(`Got memory stats: ${JSON.stringify(response.data)}`)
  }

  response.data.forEach((element: MemoryStats) => {
    activeMemoryX.push({
      x: element.time,
      y:
        element.activeMemoryMb && element.activeMemoryMb > 0
          ? element.activeMemoryMb
          : 0
    })

    if (memoryStartTime === null) {
      memoryStartTime = element.time
    }
    memoryEndTime = element.time
  })

  // The latest sample carries the final totals; the first sample's RAM
  // total is good enough if the runtime never changes.
  const last: MemoryStats | undefined = response.data[response.data.length - 1]
  const ram = last ? last.totalMemoryMb : totalRamMb
  const swap = last ? last.swapTotalMb : 0

  return {
    activeMemoryX,
    totalRamMb: Number.isFinite(ram) ? ram : totalRamMb,
    totalRamPlusSwapMb:
      (Number.isFinite(ram) ? ram : totalRamMb) +
      (Number.isFinite(swap) ? swap : 0),
    memoryStartTime,
    memoryEndTime
  }
}

async function getNetworkStats(): Promise<ProcessedNetworkStats> {
  const networkReadX: ProcessedStats[] = []
  const networkWriteX: ProcessedStats[] = []

  logger.debug('Getting network stats ...')
  const response = await axios.get(
    `http://localhost:${STAT_SERVER_PORT}/network`
  )
  if (logger.isDebugEnabled()) {
    logger.debug(`Got network stats: ${JSON.stringify(response.data)}`)
  }

  response.data.forEach((element: NetworkStats) => {
    networkReadX.push({
      x: element.time,
      y: element.rxMb && element.rxMb > 0 ? element.rxMb : 0
    })

    networkWriteX.push({
      x: element.time,
      y: element.txMb && element.txMb > 0 ? element.txMb : 0
    })
  })

  return { networkReadX, networkWriteX }
}

async function getDiskStats(): Promise<ProcessedDiskStats> {
  const diskReadX: ProcessedStats[] = []
  const diskWriteX: ProcessedStats[] = []

  logger.debug('Getting disk stats ...')
  const response = await axios.get(`http://localhost:${STAT_SERVER_PORT}/disk`)
  if (logger.isDebugEnabled()) {
    logger.debug(`Got disk stats: ${JSON.stringify(response.data)}`)
  }

  response.data.forEach((element: DiskStats) => {
    diskReadX.push({
      x: element.time,
      y: element.rxMb && element.rxMb > 0 ? element.rxMb : 0
    })

    diskWriteX.push({
      x: element.time,
      y: element.wxMb && element.wxMb > 0 ? element.wxMb : 0
    })
  })

  return { diskReadX, diskWriteX }
}

async function getDiskSizeStats(): Promise<ProcessedDiskSizeStats> {
  const diskTotalX: ProcessedStats[] = []
  const diskUsedX: ProcessedStats[] = []

  logger.debug('Getting disk size stats ...')
  const response = await axios.get(
    `http://localhost:${STAT_SERVER_PORT}/disk_size`
  )
  if (logger.isDebugEnabled()) {
    logger.debug(`Got disk size stats: ${JSON.stringify(response.data)}`)
  }

  response.data.forEach((element: DiskSizeStats) => {
    diskTotalX.push({
      x: element.time,
      y:
        element.totalSizeMb && element.totalSizeMb > 0 ? element.totalSizeMb : 0
    })

    diskUsedX.push({
      x: element.time,
      y: element.usedSizeMb && element.usedSizeMb > 0 ? element.usedSizeMb : 0
    })
  })

  return { diskTotalX, diskUsedX }
}

///////////////////////////

export async function start(): Promise<boolean> {
  logger.info(`Starting stat collector ...`)

  try {
    let metricFrequency = 0
    const metricFrequencyInput: string = core.getInput('metric_frequency')
    if (metricFrequencyInput) {
      const metricFrequencyVal: number = parseInt(metricFrequencyInput)
      if (Number.isInteger(metricFrequencyVal)) {
        metricFrequency = metricFrequencyVal * 1000
      }
    }

    const child: ChildProcess = spawn(
      process.argv[0],
      [path.join(__dirname, '../scw/index.js')],
      {
        detached: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          WORKFLOW_TELEMETRY_STAT_FREQ: metricFrequency
            ? `${metricFrequency}`
            : undefined
        }
      }
    )
    child.unref()

    logger.info(`Started stat collector`)

    return true
  } catch (error: any) {
    logger.error('Unable to start stat collector')
    logger.error(error)

    return false
  }
}

export async function finish(currentJob: WorkflowJobType): Promise<boolean> {
  logger.info(`Finishing stat collector ...`)

  try {
    // Trigger stat collect, so we will have remaining stats since the latest schedule
    await triggerStatCollect()

    logger.info(`Finished stat collector`)

    return true
  } catch (error: any) {
    logger.error('Unable to finish stat collector')
    logger.error(error)

    return false
  }
}

export async function report(
  currentJob: WorkflowJobType
): Promise<string | null> {
  logger.info(`Reporting stat collector result ...`)

  try {
    const postContent: string = await reportWorkflowMetrics()

    logger.info(`Reported stat collector result`)

    return postContent
  } catch (error: any) {
    logger.error('Unable to report stat collector result')
    logger.error(error)

    return null
  }
}
