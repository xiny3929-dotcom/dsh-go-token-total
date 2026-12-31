// Sums the host's durable per-conversation token usage for the dsh-go app.
// Reads DSH's own session projection cache, with the wallet ledger only for
// conversations that were deleted and no longer have a projection cache.
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'dsh-go-token-total'

const REFRESH_MS = 10_000
const NUMBER = new Intl.NumberFormat('en-US')

function dshHome() {
  return process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

function count(value) {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function buckets(source) {
  return {
    input: count(source?.uncachedInputTokens ?? source?.input),
    output: count(source?.outputTokens ?? source?.output),
    cacheRead: count(source?.cacheReadTokens ?? source?.cacheRead),
    cacheWrite: count(source?.cacheWriteTokens ?? source?.cacheWrite),
  }
}

function totalOf(usage) {
  return usage.input + usage.output + usage.cacheRead + usage.cacheWrite
}

function cleanTitle(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

function short(value, en) {
  if (en) {
    if (value >= 1e12) return `${(value / 1e12).toFixed(2)}T`
    if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`
    if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`
    if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`
    return String(Math.round(value))
  }
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)} 万亿`
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)} 亿`
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)} 万`
  return NUMBER.format(Math.round(value))
}

function clipped(value, max) {
  const text = String(value)
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function sumUsage(rows) {
  return rows.reduce((total, row) => ({
    input: total.input + row.usage.input,
    output: total.output + row.usage.output,
    cacheRead: total.cacheRead + row.usage.cacheRead,
    cacheWrite: total.cacheWrite + row.usage.cacheWrite,
  }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
}

function walletBuckets(session) {
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  for (const bucket of ['official', 'third']) {
    const models = session?.[bucket]?.models
    if (!models || typeof models !== 'object') continue
    for (const model of Object.values(models)) {
      const next = buckets(model)
      usage.input += next.input
      usage.output += next.output
      usage.cacheRead += next.cacheRead
      usage.cacheWrite += next.cacheWrite
    }
  }
  return usage
}

async function readRows(locale) {
  const en = String(locale ?? '').toLowerCase().startsWith('en')
  const home = dshHome()
  const cacheDir = join(home, 'storages', 'session_projcache', 'sessions')
  const rows = []
  const seen = new Set()

  let files = []
  try {
    files = await readdir(cacheDir)
  } catch {
    // A host without the projection cache has no per-conversation totals.
  }

  await Promise.all(files.filter((file) => file.endsWith('.json')).map(async (file) => {
    try {
      const raw = await readFile(join(cacheDir, file), 'utf8')
      const parsed = JSON.parse(raw)
      const data = parsed?.record?.rows
      const totals = data?.tokenUsage?.val?.totals
      if (!totals) return
      const id = file.slice(0, -5)
      const usage = buckets(totals)
      seen.add(id)
      rows.push({
        id,
        title: cleanTitle(data?.title?.val, en ? 'Untitled chat' : '未命名对话'),
        usage,
        total: totalOf(usage),
      })
    } catch {
      // A live session cache can be mid-write; the next refresh retries it.
    }
  }))

  // Deleted conversations are gone from the projection cache, but the wallet
  // ledger still keeps their aggregate token counters.
  try {
    const raw = await readFile(join(home, 'storages', 'wallet.json'), 'utf8')
    const wallet = JSON.parse(raw)
    for (const [id, session] of Object.entries(wallet?.sessions ?? {})) {
      if (seen.has(id) || !session || typeof session !== 'object') continue
      const usage = walletBuckets(session)
      const total = totalOf(usage)
      if (total <= 0) continue
      rows.push({
        id,
        title: en ? 'Deleted chat' : '已删除的对话',
        usage,
        total,
        deleted: true,
      })
    }
  } catch {
    // The wallet is optional; active conversations still count without it.
  }

  return rows.sort((left, right) => right.total - left.total)
}

async function snapshot(scope, caps) {
  const en = String(caps?.locale ?? '').toLowerCase().startsWith('en')
  const rows = await readRows(caps?.locale)
  const totals = sumUsage(rows)
  const grand = totalOf(totals)
  const prompt = totals.input + totals.cacheRead
  const hit = prompt > 0 ? `${(totals.cacheRead / prompt * 100).toFixed(2)}%` : '—'
  const current = rows.find((row) => row.id === scope?.sessionId)
  return {
    grand,
    totalLabel: short(grand, en),
    totalExact: `${en ? `${rows.length} chats` : `${rows.length} 个对话`} · ${NUMBER.format(grand)} tokens`,
    inputLabel: short(totals.input, en),
    outputLabel: short(totals.output, en),
    cacheLabel: short(totals.cacheRead, en),
    cacheHit: en ? `Hit ${hit}` : `命中 ${hit}`,
    currentLabel: current ? short(current.total, en) : '—',
    currentExact: current ? `${NUMBER.format(current.total)} tokens` : '',
    rows: rows.slice(0, 20).map((row) => ({
      title: clipped(row.title, 24),
      trailing: short(row.total, en),
      subtitle: row.id === scope?.sessionId
        ? (en ? 'Current chat' : '当前对话')
        : (row.deleted
          ? (en ? 'Deleted chat' : '已删除')
          : undefined),
    })),
  }
}

function stripText(data, en) {
  return clipped(en
    ? `Total ${short(data.grand, true)} tokens`
    : `总消耗 ${short(data.grand, false)} token`, 24)
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.strip('grand-total', (scope, emit, caps) => {
      let stopped = false
      const tick = async () => {
        try {
          const data = await snapshot(scope, caps)
          if (stopped) return
          emit({
            text: stripText(data, String(caps?.locale ?? '').toLowerCase().startsWith('en')),
            icon: 'chart',
            tone: 'info',
          })
        } catch {
          // Keep the last reading; the next tick retries.
        }
      }
      void tick()
      const timer = setInterval(tick, REFRESH_MS)
      return () => {
        stopped = true
        clearInterval(timer)
      }
    })

    ctx.dshGo.panel('overview', {
      view: (scope, caps) => {
        const en = String(caps?.locale ?? '').toLowerCase().startsWith('en')
        return {
          type: 'stack',
          title: en ? 'Token total' : 'Token 总量',
          children: [
            {
              type: 'metric',
              label: en ? 'Total used' : '总消耗',
              value: { $: 'data.totalLabel' },
              caption: { $: 'data.totalExact' },
            },
            {
              type: 'row',
              children: [
                { type: 'metric', label: en ? 'Uncached input' : '新输入', value: { $: 'data.inputLabel' } },
                { type: 'metric', label: en ? 'Output' : '输出', value: { $: 'data.outputLabel' } },
              ],
            },
            {
              type: 'metric',
              label: en ? 'Cache read' : '缓存读取',
              value: { $: 'data.cacheLabel' },
              caption: { $: 'data.cacheHit' },
            },
            {
              type: 'metric',
              label: en ? 'This chat' : '本对话',
              value: { $: 'data.currentLabel' },
              caption: { $: 'data.currentExact' },
            },
            { type: 'list', items: { $: 'data.rows' } },
          ],
        }
      },
      data: (scope, emit, caps) => {
        let stopped = false
        const tick = async () => {
          try {
            const data = await snapshot(scope, caps)
            if (!stopped) emit(data)
          } catch {
            // Leave the last complete snapshot on screen.
          }
        }
        void tick()
        const timer = setInterval(tick, REFRESH_MS)
        return () => {
          stopped = true
          clearInterval(timer)
        }
      },
    })
  })
}
