import {
  LineGraphOptions,
  ProcessedStats,
  StackedAreaGraphOptions
} from './interfaces'

// GFM-safe legend swatch: displays the hex color code as a compact inline
// color reference, followed by the bold label. GitHub strips inline SVGs
// for security, so we can't embed colored squares via image data URIs.
function formatLegendSwatch(label: string, color: string): string {
  const hex = color.substring(0, 7)
  return `\`${hex}\` **${label}**`
}

// Convert a Date to a numeric UTC HHMMSS value, e.g. 02:44:50 -> 24450.
// Leading zeros are not representable as a number, but Mermaid's x-axis
// range syntax requires bare numbers (not quoted strings).
function formatHhmmss(date: Date): number {
  const hours = date.getUTCHours()
  const minutes = date.getUTCMinutes()
  const seconds = date.getUTCSeconds()
  return hours * 10000 + minutes * 100 + seconds
}

// Restrict how many decimal places we emit, but only for "large" floats so
// that small values (< 1) don't get collapsed to 0.
function formatValue(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  const abs = Math.abs(value)
  if (abs === 0) {
    return 0
  }
  // Tiny values keep full precision - toFixed would lose them entirely.
  if (abs < 1) {
    return value
  }
  // Integers and larger numbers are trimmed to two decimals.
  return Number(value.toFixed(2))
}

// Min-Max Decimation: splits the data stream into horizontal buckets and
// retains only the absolute minimum and maximum y-values for each bucket,
// ensuring spikes and valleys are never clipped out. Always preserves the
// first and last data points for chart boundary context.
export function subSample(
  points: ProcessedStats[],
  maxSamples: number = 500
): ProcessedStats[] {
  if (points.length <= maxSamples) {
    return points
  }

  // Short-circuit for flat (constant) data — only first + last are needed.
  // This naturally produces the minimal 2-point line that Mermaid needs for
  // a horizontal reference, avoiding redundant intermediate points.
  const firstY = points[0].y
  if (points.every(p => p.y === firstY)) {
    return [points[0], points[points.length - 1]]
  }

  // Min-max decimation: each bucket contributes up to 2 points (min + max).
  // Reserve 2 slots for the first and last points to guarantee chart
  // boundary coverage.
  const bucketCount = Math.max(1, Math.floor((maxSamples - 2) / 2))
  const bucketSize = (points.length - 1) / bucketCount

  // Use a Set to deduplicate when min === max in a bucket.
  const indices = new Set<number>()
  indices.add(0)
  indices.add(points.length - 1)

  for (let i = 0; i < bucketCount; i++) {
    const start = Math.round(i * bucketSize)
    const end = Math.min(points.length - 1, Math.round((i + 1) * bucketSize))

    let minIdx = start
    let maxIdx = start
    for (let j = start; j <= end; j++) {
      if (points[j].y < points[minIdx].y) minIdx = j
      if (points[j].y > points[maxIdx].y) maxIdx = j
    }

    indices.add(minIdx)
    indices.add(maxIdx)
  }

  return [...indices].sort((a, b) => a - b).map(i => points[i])
}

function buildChartHeader(
  width: number,
  height: number,
  plotColorPalette: string
): string {
  return `\`\`\`mermaid
---
config:
  xyChart:
    width: ${width}
    height: ${height}
    xAxis:
      labelFontSize: 10
      showTick: true
  themeVariables:
    xyChart:
      plotColorPalette: '${plotColorPalette}'
---
xychart`
}

export async function getLineGraph(options: LineGraphOptions): Promise<string> {
  const width = 1200
  const height = 350

  // Sample all lines independently
  const sampledLines = options.lines.map(line => ({
    label: line.label,
    color: line.color,
    points: subSample(line.points, options.maxSamples)
  }))

  // Compute global x-axis range across all lines
  let xFirst = Infinity
  let xLast = -Infinity
  for (const line of sampledLines) {
    if (line.points.length > 0) {
      const first = formatHhmmss(new Date(line.points[0].x))
      const last = formatHhmmss(new Date(line.points[line.points.length - 1].x))
      if (first < xFirst) xFirst = first
      if (last > xLast) xLast = last
    }
  }

  // plotColorPalette assigns colors sequentially to line entries.
  // The order here is the same as chart lines and legend.
  const plotColorPalette = sampledLines.map(l => l.color).join(', ')

  const series = sampledLines
    .map(line => `line [${line.points.map(p => formatValue(p.y)).join(',')}]`)
    .join('\n  ')

  const chartContent = `${buildChartHeader(width, height, plotColorPalette)}
  x-axis "Time (hhmmss)" ${xFirst} --> ${xLast}
  y-axis "${options.label}"
  ${series}
\`\`\`
${sampledLines.map(l => formatLegendSwatch(l.label, l.color)).join('\n')}
`

  return chartContent.trim()
}

export async function getStackedAreaGraph(
  options: StackedAreaGraphOptions
): Promise<string> {
  const width = 1200
  const height = 350

  const firstArea = options.areas[0] // Assuming all areas share x values
  const sampledFirst = subSample(firstArea.points, options.maxSamples)
  const xFirst = formatHhmmss(new Date(sampledFirst[0].x))
  const xLast = formatHhmmss(new Date(sampledFirst[sampledFirst.length - 1].x))

  // Sum each area on top of the previous one to produce stacked values.
  const stackedBars: number[][] = []
  const sampledAreas = options.areas.map(area => ({
    label: area.label,
    color: area.color,
    points: subSample(area.points, options.maxSamples)
  }))

  for (const a of sampledAreas) {
    const lastStackedBar =
      stackedBars.length > 0
        ? stackedBars[stackedBars.length - 1]
        : (new Array(a.points.length).fill(0) as number[])
    const currentStackedBar = a.points.map(
      (point, index) => point.y + lastStackedBar[index]
    )
    stackedBars.push(currentStackedBar)
  }

  const plotColorPalette = [...sampledAreas]
    .reverse()
    .flatMap((area, i) => [
      area.color,
      `${area.color.substring(0, 7)}${((50 / sampledAreas.length) * (i + 1) + 10 * (i + 1)).toFixed(0)}`
    ])
    .join(', ')

  const series = [...stackedBars]
    .reverse()
    .flatMap(bar => [
      `line [${bar.map(formatValue).join(',')}]`,
      `bar [${bar.map(formatValue).join(',')}]`
    ])
    .join('\n  ')

  const chartContent = `${buildChartHeader(width, height, plotColorPalette)}
  x-axis "Time (hhmmss)" ${xFirst} --> ${xLast}
  y-axis "${options.label}"
  ${series}
\`\`\`
${sampledAreas.map(area => formatLegendSwatch(area.label, area.color)).join('\n')}
`

  return chartContent.trim()
}

// Variant for the memory view: two constant reference lines for total RAM
// and total RAM + swap, plus one real graph of used memory.
export async function getMemoryGraph(options: {
  readonly label: string
  readonly axisColor: string
  readonly startTime: number
  readonly endTime: number
  readonly totalRamMb: number
  readonly totalRamPlusSwapMb: number
  readonly usedPoints: ProcessedStats[]
  /** Max data points for the used-memory series. Defaults to 1000. */
  readonly maxSamples?: number
}): Promise<string> {
  const width = 1200
  const height = 350

  const sampled = subSample(options.usedPoints, options.maxSamples)
  const xFirst = formatHhmmss(new Date(options.startTime))
  const xLast = formatHhmmss(new Date(options.endTime))

  // If sampling dropped a point, make sure we still have two timestamps to
  // match the two y-values we emit below.
  const xStart =
    sampled.length > 0 ? formatHhmmss(new Date(sampled[0].x)) : xFirst
  const xEnd =
    sampled.length > 1
      ? formatHhmmss(new Date(sampled[sampled.length - 1].x))
      : xLast

  const totalRam = formatValue(options.totalRamMb)
  const totalRamPlusSwap = formatValue(options.totalRamPlusSwapMb)
  const usedValues = sampled.map(p => formatValue(p.y))
  // Ensure at least two entries so Mermaid can draw the line.
  while (usedValues.length < 2) {
    usedValues.push(
      usedValues.length === 0 ? 0 : usedValues[usedValues.length - 1]
    )
  }

  // plotColorPalette assigns colors sequentially to line entries.
  // Order: Total RAM + Swap (red), Total RAM (dark orange), Used (blue).
  const chartContent = `\`\`\`mermaid
---
config:
  xyChart:
    width: ${width}
    height: ${height}
    xAxis:
      labelFontSize: 10
      showTick: true
  themeVariables:
    xyChart:
      plotColorPalette: '#e41a1c99, #d95f0299, #377eb899'
---
xychart
  x-axis "Time (hhmmss)" ${xStart} --> ${xEnd}
  y-axis "${options.label}"
  line [${totalRamPlusSwap},${totalRamPlusSwap}]
  line [${totalRam},${totalRam}]
  line [${usedValues.join(',')}]
\`\`\`
${formatLegendSwatch('Total RAM + Swap', '#e41a1c')}
${formatLegendSwatch('Total RAM', '#d95f02')}
${formatLegendSwatch('Used', '#377eb8')}
`

  return chartContent.trim()
}
