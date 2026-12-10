import * as React from 'react'
import { ArrowUp, BarChart2 } from 'lucide-react'
import type { DailySeriesPoint } from '@/modules/analytics/analyticsService'

function formatShortDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(dt.getTime())) return isoDate
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt)
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`

  let d = `M ${points[0]!.x} ${points[0]!.y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i]!
    const p1 = points[i + 1]!
    const cx = (p0.x + p1.x) / 2
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`
  }
  return d
}

export function GrowthActivityChart({
  totalContacts,
  contactsGrowthInWindow,
  dmsSent,
  series,
  loading = false,
}: {
  totalContacts: number
  contactsGrowthInWindow: number
  dmsSent: number
  series: DailySeriesPoint[]
  loading?: boolean
}) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null)
  const gradientId = React.useId()

  const width = 760
  const height = 210
  const padLeft = 44
  const padRight = 22
  const padTop = 18
  const padBottom = 30
  const plotWidth = width - padLeft - padRight
  const plotHeight = height - padTop - padBottom
  const baselineY = padTop + plotHeight

  const contactValues = series.map((s) => s.cumulativeContacts)
  const rawMin = contactValues.length > 0 ? Math.min(...contactValues) : 0
  const rawMax = contactValues.length > 0 ? Math.max(...contactValues) : 0
  const minVal = rawMin
  const maxVal = rawMax > rawMin ? rawMax : rawMin + Math.max(1, dmsSent, 5)
  const maxDms = Math.max(1, ...series.map((s) => s.dms))

  const coords = series.map((pt, idx) => {
    const x =
      series.length <= 1
        ? padLeft + plotWidth / 2
        : padLeft + (idx / (series.length - 1)) * plotWidth
    const ratio = (pt.cumulativeContacts - minVal) / (maxVal - minVal)
    const y = baselineY - ratio * (plotHeight - 16) - 8
    const dmRatio = pt.dms / maxDms
    const barH = pt.dms > 0 ? Math.max(6, dmRatio * (plotHeight * 0.28)) : 2
    return { x, y, barH, point: pt }
  })

  const linePath = buildSmoothPath(coords)
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1]!.x} ${baselineY} L ${coords[0]!.x} ${baselineY} Z`
      : ''

  const gridLines = [0, 0.33, 0.66, 1].map((t) => padTop + t * plotHeight)
  const activeHover =
    hoveredIdx !== null && coords[hoveredIdx] ? coords[hoveredIdx]! : null

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#141419] p-5 md:p-6">
      {/* Top Stats Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Audience Growth
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
            <span className="text-3xl font-bold tracking-tight tabular-nums text-white">
              {loading ? '—' : totalContacts.toLocaleString()}
            </span>
            <span className="inline-flex items-center gap-0.5 text-xs font-medium text-emerald-400">
              <ArrowUp className="h-3 w-3" />
              {loading ? '0' : contactsGrowthInWindow.toLocaleString()}
            </span>
            <span className="text-xs text-zinc-400">Last 7 days</span>
          </div>
        </div>

        <div className="text-right text-xs">
          <span className="font-semibold tabular-nums text-white">
            {loading ? '0' : dmsSent.toLocaleString()}
          </span>{' '}
          <span className="text-zinc-400">automated DMs sent in this window</span>
        </div>
      </div>

      {/* SVG Dual Line + Bar Chart */}
      <div className="relative mt-5">
        {activeHover ? (
          <div className="pointer-events-none absolute right-2 top-0 z-10 rounded-lg border border-white/[0.1] bg-[#1b1b22] px-3 py-1.5 text-[11px] shadow-lg">
            <span className="font-medium text-white">
              {formatShortDate(activeHover.point.date)}
            </span>
            <span className="mx-1.5 text-zinc-500">·</span>
            <span className="text-violet-300">
              {activeHover.point.cumulativeContacts.toLocaleString()} contacts
            </span>
            <span className="mx-1.5 text-zinc-500">·</span>
            <span className="text-zinc-300">
              {activeHover.point.dms.toLocaleString()} DMs
            </span>
          </div>
        ) : null}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-52 w-full overflow-visible"
          role="img"
          aria-label="7-day audience growth and automated DMs chart"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y-Axis Bounds */}
          {gridLines.map((yPos, i) => (
            <line
              key={i}
              x1={padLeft}
              y1={yPos}
              x2={width - padRight}
              y2={yPos}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="1"
            />
          ))}

          <text
            x={padLeft - 8}
            y={padTop + 4}
            textAnchor="end"
            className="fill-zinc-500 text-[10px]"
          >
            {maxVal.toLocaleString()}
          </text>
          <text
            x={padLeft - 8}
            y={baselineY - 6}
            textAnchor="end"
            className="fill-zinc-500 text-[10px]"
          >
            {minVal.toLocaleString()}
          </text>

          {/* Daily Automated DM Bars along Baseline */}
          {coords.map((c, idx) => (
            <rect
              key={`bar-${c.point.date}`}
              x={c.x - 6}
              y={baselineY - c.barH}
              width={12}
              height={c.barH}
              rx={2.5}
              fill={
                hoveredIdx === idx
                  ? 'rgba(167, 139, 250, 0.72)'
                  : c.point.dms > 0
                    ? 'rgba(139, 92, 246, 0.48)'
                    : 'rgba(139, 92, 246, 0.22)'
              }
            />
          ))}

          {/* Area Fill & Violet Line */}
          {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="#8b5cf6"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Hover Vertical Guide */}
          {activeHover ? (
            <line
              x1={activeHover.x}
              y1={padTop}
              x2={activeHover.x}
              y2={baselineY}
              stroke="rgba(167, 139, 250, 0.28)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          ) : null}

          {/* Data Nodes + X-Axis Labels + Wide Hover Hit Targets */}
          {coords.map((c, idx) => (
            <g
              key={c.point.date}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <circle
                cx={c.x}
                cy={c.y}
                r={hoveredIdx === idx ? 5 : 3.8}
                fill="#141419"
                stroke="#a78bfa"
                strokeWidth="2"
              />
              <text
                x={c.x}
                y={height - 6}
                textAnchor="middle"
                className="fill-zinc-500 text-[10px]"
              >
                {formatShortDate(c.point.date)}
              </text>
              <rect
                x={c.x - 28}
                y={padTop}
                width={56}
                height={plotHeight + padBottom}
                fill="transparent"
              />
            </g>
          ))}
        </svg>

        {/* Bottom Legend */}
        <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
          <BarChart2 className="h-3.5 w-3.5 text-violet-400" />
          <span>bar height = automated DMs that day</span>
        </div>
      </div>
    </div>
  )
}
