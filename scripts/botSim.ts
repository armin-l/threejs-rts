// ============================================================
// Bot-vs-Bot balancing harness (#41).
//
// Runs two AISystem bots (hard 'player_1' vs normal 'neutral_ai')
// against a headless store with a fake clock, over several terrain
// seeds, and writes a JSON report to docs/balancing/ for the
// balancing pass (#15).
//
// Usage: npm run sim
//
// Note (#75): AI production is resource-driven — both bots own a
// resource pool, buy workers from their town centers and fund
// military production from gatherer income. The harness grants both
// sides AI_START_RESOURCES at setup (it never runs seedWorld, which
// grants the purse in the real game).
// ============================================================

import * as fs from 'node:fs'
import * as path from 'node:path'
import { createGameStore } from '../src/store/gameStore'
import { AISystem, AI_START_RESOURCES } from '../src/systems/AISystem'
import type { FactionValue, Vector3, BuildingTypeValue, Unit } from '../src/types'

const SEEDS = [1337, 424242, 777777, 31337, 900113]
const MAX_SECONDS = 900 // matches should land in 5–15 min; beyond = timeout
const SAMPLE_EVERY_SECONDS = 10
const TICK_MS = 100
const FACTIONS: FactionValue[] = ['player_1', 'neutral_ai']

/** Minimal Date.now fake (same pattern as tests/helpers/simClock.ts). */
class FakeClock {
  private now: number
  private original = Date.now
  private patched = (): number => this.now
  constructor(startMs: number) { this.now = startMs }
  start(): void { Date.now = this.patched }
  stop(): void { Date.now = this.original }
  advance(ms: number): void { this.now += ms }
}

type Store = ReturnType<typeof createGameStore>

/** Place a building near (cx, cz); addBuilding's placement guard
 *  rejects impassable/occupied cells, so just try ring candidates. */
function placeBuilding(store: Store, buildingType: BuildingTypeValue, faction: FactionValue, cx: number, cz: number): string | null {
  const snap = store.getState().terrain.snapshot()
  for (let r = 0; r < 20; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
        const pos: Vector3 = { x: cx + dx, y: 0, z: cz + dz }
        if (!snap[pos.z]?.[pos.x]?.passable) continue
        const id = store.getState().addBuilding({
          buildingType,
          position: pos,
          faction,
        })
        if (id) return id
      }
    }
  }
  return null
}

function setupWorld(store: Store): void {
  const s = () => store.getState()
  // Symmetric bases (#15): both sides get a TC + barracks, mirrored
  // around the map centre, plus mirrored resource nodes — a fair
  // matchup for balancing runs (neither bot starts ahead).
  placeBuilding(store, 'towncenter', 'player_1', 16, 16)
  placeBuilding(store, 'barracks', 'player_1', 20, 16)
  placeBuilding(store, 'towncenter', 'neutral_ai', 36, 36)
  placeBuilding(store, 'barracks', 'neutral_ai', 32, 36)
  // Mirrored node pairs (x,z) around centre (26,26). #75: sized for the
  // paid economy — with production costing resources the 4 default
  // nodes (100 each) were exhausted around t≈130s and every match
  // stalled at worker level (observed in the 100-seed run). Gold 3000 /
  // wood 2000 per node keeps both economies alive for the full 900s.
  const NODE_AMOUNT: Record<'gold' | 'wood', number> = { gold: 3000, wood: 2000 }
  for (const [x, z, type] of [[12, 28, 'gold'], [28, 12, 'wood'], [40, 24, 'gold'], [24, 40, 'wood']] as const) {
    s().addResourceNode({ position: { x, y: 0, z }, resourceType: type, amount: NODE_AMOUNT[type] })
  }
  // #75: bootstrap both bots — the harness has no seeded units, so each
  // faction starts with the AI purse to buy its first workers. The
  // player-side bot spends from playerResources (creditFaction routes).
  s().creditFaction('player_1', AI_START_RESOURCES.wood, AI_START_RESOURCES.gold)
  s().creditFaction('neutral_ai', AI_START_RESOURCES.wood, AI_START_RESOURCES.gold)
}

interface FactionSample {
  units: number
  unitsByType: Record<string, number>
  buildings: number
  buildingHp: number
  /** #75: the faction's resource pool at sample time (player pool for
   *  player_1, aiResources entry for AI factions). */
  resources: { wood: number; gold: number }
}

interface Sample {
  t: number
  factions: Record<string, FactionSample>
  playerResources: { wood: number; gold: number }
}

function sample(store: Store, t: number): Sample {
  const st = store.getState()
  const factions: Record<string, FactionSample> = {}
  for (const f of FACTIONS) {
    factions[f] = { units: 0, unitsByType: {}, buildings: 0, buildingHp: 0, resources: { wood: 0, gold: 0 } }
  }
  for (const e of st.entitiesById.values()) {
    const bucket = factions[e.faction]
    if (!bucket) continue
    if (e.type === 'unit') {
      const u = e as Unit
      bucket.units++
      bucket.unitsByType[u.unitType] = (bucket.unitsByType[u.unitType] ?? 0) + 1
    } else if (e.type === 'building') {
      bucket.buildings++
      bucket.buildingHp += e.hp
    }
  }
  // #75: per-faction economy snapshot — the player pool vs the AI pool.
  factions.player_1.resources = { wood: st.playerResources.wood, gold: st.playerResources.gold }
  const aiRes = st.aiResources.neutral_ai
  factions.neutral_ai.resources = { wood: aiRes?.wood ?? 0, gold: aiRes?.gold ?? 0 }
  return {
    t,
    factions,
    playerResources: { ...st.playerResources },
  }
}

interface MatchReport {
  seed: number
  result: 'decisive' | 'timeout'
  winner: FactionValue | null
  reason: string | null
  durationSeconds: number
  samples: Sample[]
}

type Difficulty = 'easy' | 'normal' | 'hard'

function parseArgs(): { a: Difficulty; b: Difficulty; seeds: number[] } {
  const args: Record<string, string> = {}
  for (const argv of process.argv.slice(2)) {
    const m = /^--(\w+)=(.+)$/.exec(argv)
    if (m) args[m[1]] = m[2]
  }
  const diff = (v: string | undefined): Difficulty =>
    v === 'easy' || v === 'normal' || v === 'hard' ? v : 'normal'
  const seeds = args.seeds
    ? args.seeds.split(',').map((s) => Number(s)).filter((n) => Number.isFinite(n))
    : SEEDS
  return { a: diff(args.a), b: diff(args.b), seeds: seeds.length ? seeds : SEEDS }
}

function runMatch(seed: number, diffA: Difficulty, diffB: Difficulty): MatchReport {
  const store = createGameStore(undefined, {
    terrainSeed: seed,
    aiSystems: [new AISystem(diffA, 'player_1'), new AISystem(diffB, 'neutral_ai')],
  })
  setupWorld(store)

  const clock = new FakeClock(store.getState().turnState.tickTimestampMs)
  clock.start()
  const samples: Sample[] = []
  const sampleEveryTicks = (SAMPLE_EVERY_SECONDS * 1000) / TICK_MS
  const ticks = Math.round((MAX_SECONDS * 1000) / TICK_MS)
  let elapsed = 0
  try {
    for (let i = 0; i < ticks; i++) {
      clock.advance(TICK_MS)
      store.getState().tickTurn()
      elapsed += TICK_MS / 1000
      if (i % sampleEveryTicks === 0) samples.push(sample(store, elapsed))
      const st = store.getState()
      if (st.phaseConfig.phase === 'gameover') {
        return {
          seed,
          result: 'decisive',
          winner: st.phaseConfig.winner ?? null,
          reason: st.phaseConfig.reason ?? null,
          durationSeconds: Math.round(elapsed),
          samples,
        }
      }
    }
    return { seed, result: 'timeout', winner: null, reason: null, durationSeconds: Math.round(elapsed), samples }
  } finally {
    clock.stop()
  }
}

function main(): void {
  const started = Date.now()
  const cfg = parseArgs()
  const matches = cfg.seeds.map((seed) => {
    const report = runMatch(seed, cfg.a, cfg.b)
    const last = report.samples[report.samples.length - 1]
    console.log(
      `seed ${seed}: ${report.result} in ${report.durationSeconds}s` +
        ` winner=${report.winner ?? '-'} reason=${report.reason ?? '-'}` +
        ` | final units p1=${last?.factions.player_1.units} ai=${last?.factions.neutral_ai.units}` +
        ` buildings p1=${last?.factions.player_1.buildings} ai=${last?.factions.neutral_ai.buildings}`,
    )
    return report
  })

  const wins: Record<string, number> = {}
  for (const m of matches) {
    if (m.winner) wins[m.winner] = (wins[m.winner] ?? 0) + 1
  }
  const decisive = matches.filter((m) => m.result === 'decisive')
  const avgDuration = decisive.length
    ? Math.round(decisive.reduce((sum, m) => sum + m.durationSeconds, 0) / decisive.length)
    : null

  const report = {
    generatedAt: new Date().toISOString(),
    harness: {
      matchup: { player_1: `AISystem(${cfg.a})`, neutral_ai: `AISystem(${cfg.b})` },
      seeds: cfg.seeds,
      maxSeconds: MAX_SECONDS,
      sampleEverySeconds: SAMPLE_EVERY_SECONDS,
      tickMs: TICK_MS,
      note: '#75: AI production is resource-driven (gatherer cycle) — both bots bootstrap with AI_START_RESOURCES and the mirrored nodes are sized for the paid economy (gold 3000 / wood 2000 each); per-faction resource pools are sampled.',
      wallClockMs: Date.now() - started,
    },
    summary: {
      matches: matches.length,
      decisive: decisive.length,
      timeouts: matches.length - decisive.length,
      wins,
      avgDurationSeconds: avgDuration,
    },
    matches,
  }

  const outDir = path.join(__dirname, '..', '..', 'docs', 'balancing')
  fs.mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outFile = path.join(outDir, `balancing-report-${stamp}.json`)
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2))
  // Stable pointer for tooling / the balancing pass (#15).
  fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(report, null, 2))
  console.log(`\nreport: ${path.relative(process.cwd(), outFile)}`)
}

main()