// ============================================================
// Three.js RTS — Instanced unit rendering support (#70, DEC-008)
//
// DEC-008: above 100 units the per-unit React mesh + per-frame
// driver stops paying off and unit bodies switch to InstancedMesh.
// This module holds the pure, headless-testable parts of that
// switch:
//   - the threshold rule (shouldUseInstancedUnits)
//   - the conditional-overlay rules (React overlays — selection
//     ring and the drei <Html> bars — only for units whose bars
//     carry information: selected / damaged / gathering)
//   - the per-frame instance writer (matrices + instance colours)
//
// The selector architecture (#36) is untouched: the React layers
// still subscribe to narrow slices; only the unit BODY rendering
// changes above the threshold, and only in the body — every bar,
// ring and command that the classic path can show still shows.
// ============================================================

import * as THREE from 'three'
import { unitParts, unitVariant, UNIT_ACCENTS, type UnitKind, type UnitPart } from './UnitVisuals'
import { factionColorSet, type FactionPalette } from './FactionColors'
import { flashIntensity, deathFadeProgress, type FlashMap } from './HitFeedback'
import type { FactionValue, Unit } from '../types'

/** DEC-008 threshold: instancing only pays off ABOVE 100 units.
 *  At or below the threshold the classic per-unit React path runs
 *  unchanged (no risk for short matches). */
export const INSTANCED_THRESHOLD = 100

/** #70: switch unit bodies to InstancedMesh above the threshold. */
export function shouldUseInstancedUnits(unitCount: number): boolean {
  return unitCount > INSTANCED_THRESHOLD
}

/** #70: HP-bar rule — mirrors the classic path exactly: an HP bar
 *  only renders for a DAMAGED unit (the classic <HPBar> self-hides
 *  at full HP; selection shows the ring, not the bar). */
export function unitNeedsHpBar(hp: number, maxHp: number): boolean {
  return hp < maxHp
}

/** #70: overlay-membership rule — which units keep their React
 *  overlays (selection ring, HP bar, gathering progress bar) in
 *  instanced mode. This is the union of everything the classic
 *  path can EVER show for a unit, so nothing visible is lost:
 *  ring for selected units, HP bar when damaged, progress bar
 *  while gathering (both bar components self-hide when empty /
 *  full). Healthy, idle, moving units mount no overlay at all —
 *  that is the win over "one React tree per unit". */
export function needsBarOverlay(
  u: { hp: number; maxHp: number; action: string },
  selected: boolean,
): boolean {
  return selected || u.hp < u.maxHp || u.action === 'gathering'
}

/** Minimal entity shape the membership rule needs (Unit satisfies it). */
export interface MembershipEntity {
  id: string
  faction: FactionValue
  position: { x: number; y: number; z: number }
  hp: number
  maxHp: number
  action: string
}

/** #70: stable membership signature for the overlay layer — the
 *  sorted, comma-joined ids of all units whose overlays are needed
 *  (selected / damaged / gathering). Returned as a string so the
 *  zustand selector only re-renders the overlay layer when the
 *  membership actually CHANGES — never per tick (#36 pattern
 *  preserved: no per-tick React work for unit motion).
 *
 *  Fog filtering is the caller's job (the roster handed in is
 *  already fog-filtered, exactly like the classic UnitsLayer). */
export function barMembershipKey(
  units: Iterable<MembershipEntity>,
  selectedIds: readonly string[],
): string {
  const selected = new Set(selectedIds)
  const ids: string[] = []
  for (const u of units) {
    if (!needsBarOverlay(u, selected.has(u.id))) continue
    ids.push(u.id)
  }
  return ids.sort().join(',')
}

// ============================================================
// Instance batches + writer
// ============================================================

/** Group visible units by silhouette kind and build one batch per
 *  (kind, part) pair — body + accent tool, the #26 recipe. Batch
 *  `units` hold live references: the store mutates entities in
 *  place, so the per-frame writer reads current positions from
 *  them without re-scanning the roster. */
export function buildInstancedBatches(units: readonly Unit[]): InstancedBatchSpec[] {
  const byKind = new Map<UnitKind, Unit[]>()
  for (const u of units) {
    let list = byKind.get(u.unitType)
    if (!list) {
      list = []
      byKind.set(u.unitType, list)
    }
    list.push(u)
  }
  const specs: InstancedBatchSpec[] = []
  for (const kind of Object.keys(UNIT_ACCENTS) as UnitKind[]) {
    const list = byKind.get(kind)
    if (!list || list.length === 0) continue
    const parts = unitParts(kind)
    for (let i = 0; i < parts.length; i++) {
      specs.push({
        id: `${kind}:${i}`,
        kind,
        part: parts[i],
        partMatrix: partLocalMatrix(kind, i),
        // #89: 'body' AND 'detail' parts carry the faction tint;
        // only 'accent' parts keep their fixed recipe colour.
        colorMode: parts[i].tint === 'accent' ? 'accent' : 'body',
        accentColor: parts[i].color ?? UNIT_ACCENTS[kind],
        units: list,
        mesh: null,
        ids: [],
      })
    }
  }
  return specs
}

/** Per-frame context the writer needs from the store. */
export interface InstancedWriteContext {
  /** #28 hit-flash map (sim seconds). */
  flashes: FlashMap
  /** Sim time — flash/fade freeze while paused, same contract as #28. */
  simTime: number
  palette: FactionPalette
}

/** One InstancedMesh batch: all visible units of one kind × part. */
export interface InstancedBatchSpec {
  /** Stable id (`kind:partIndex`) — keys the React ref registry. */
  id: string
  kind: UnitKind
  /** The #26 recipe part this batch draws (geometry + local pose). */
  part: UnitPart
  /** Static local transform of the part inside the unit. */
  partMatrix: THREE.Matrix4
  /** 'body' → faction tint via instance colour (covers #89 'detail'
   *  parts); 'accent' → fixed tool colour (UNIT_ACCENTS). */
  colorMode: 'body' | 'accent'
  accentColor: string
  /** Live unit references of this kind (rewritten on roster re-render). */
  units: Unit[]
  /** Bound by the React ref callback; null until mounted. */
  mesh: THREE.InstancedMesh | null
  /** instanceId → unit id, rewritten every frame (pointer mapping). */
  ids: string[]
}

const _mat = new THREE.Matrix4()
const _trans = new THREE.Matrix4()
const _color = new THREE.Color()
const _white = new THREE.Color('#ffffff')

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/** #89: per-unit pose-variant matrix (yaw rotation + uniform scale
 *  from the entity-id seed). Cached per unit object in a WeakMap —
 *  the seed never changes, and the writer runs every frame. Worker
 *  only (#89 scope); other kinds return null and keep the exact #26
 *  transform, identical to the classic path's UnitEntity. */
const _variantMatrices = new WeakMap<object, THREE.Matrix4>()
function variantMatrix(u: Unit): THREE.Matrix4 | null {
  if (u.unitType !== 'worker') return null
  let m = _variantMatrices.get(u)
  if (!m) {
    const v = unitVariant(u.id)
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, v.rotY, 0))
    m = new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0, 0),
      q,
      new THREE.Vector3(v.scale, v.scale, v.scale),
    )
    _variantMatrices.set(u, m)
  }
  return m
}

/** Static local matrix of one silhouette part (module-cached — the
 *  recipes are constant, so each is composed at most once). */
const _partMatrices = new Map<string, THREE.Matrix4>()
export function partLocalMatrix(kind: UnitKind, partIndex: number): THREE.Matrix4 {
  const key = `${kind}:${partIndex}`
  let m = _partMatrices.get(key)
  if (!m) {
    const part = unitParts(kind)[partIndex]
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(part.rotation?.[0] ?? 0, part.rotation?.[1] ?? 0, part.rotation?.[2] ?? 0),
    )
    m = new THREE.Matrix4().compose(
      new THREE.Vector3(part.position[0], part.position[1], part.position[2]),
      q,
      new THREE.Vector3(1, 1, 1),
    )
    _partMatrices.set(key, m)
  }
  return m
}

/** #70: write one frame of instance matrices + colours for a batch.
 *
 *  Matrix contract — identical to the classic wrapper-group nesting
 *  T(unitPos) · S(deathFade) · [V(variant)] · T(partPos) · R(partRot):
 *    world = T(pos) · S(scale) · variantMatrix · partMatrix
 *  so part offsets scale with the death fade exactly like the
 *  wrapper group did in LiveUnit. #89: the worker variant matrix V
 *  (yaw + scale from the entity-id seed) slots in between, matching
 *  the UnitEntity group transform of the classic path — same seed,
 *  same pose on both paths.
 *
 *  Colour contract: body parts get the faction tint, accents keep
 *  their recipe colour; the #28 hit flash whitens the instance
 *  colour (per-instance emissive is not available on InstancedMesh,
 *  so the flash is a lerp toward white — visually the same pop).
 *  The death fade shrinks the instance (scale), matching the
 *  wrapper scale of the classic path; per-instance opacity fade is
 *  not available without a custom shader, so instanced mode fades
 *  by scale only — the visible effect (shrink-out) is preserved.
 *
 *  `spec.ids` is rewritten in lockstep so pointer events can map
 *  instanceId → unit id for the current frame. */
export function writeInstancedBatch(spec: InstancedBatchSpec, ctx: InstancedWriteContext): void {
  const mesh = spec.mesh
  if (!mesh) return
  const capacity = mesh.instanceMatrix.count
  const n = Math.min(spec.units.length, capacity)
  for (let i = 0; i < n; i++) {
    const u = spec.units[i]
    const fade = u.dying ? clamp01(deathFadeProgress(u.dyingAt, ctx.simTime)) : 0
    const scale = Math.max(1 - fade, 0.001)
    const flash = clamp01(flashIntensity(ctx.flashes, u.id, ctx.simTime))
    _trans.makeTranslation(u.position.x, 0, u.position.z)
    _mat.makeScale(scale, scale, scale).premultiply(_trans)
    // #89: worker pose variant (seeded yaw + scale) — null for the
    // other kinds, whose transform stays the exact #26 one.
    const vm = variantMatrix(u)
    if (vm) _mat.multiply(vm)
    _mat.multiply(spec.partMatrix)
    mesh.setMatrixAt(i, _mat)
    _color.set(
      spec.colorMode === 'body'
        ? factionColorSet(u.faction, ctx.palette).unit
        : spec.accentColor,
    )
    if (flash > 0) _color.lerp(_white, flash)
    mesh.setColorAt(i, _color)
    spec.ids[i] = u.id
  }
  spec.ids.length = n
  mesh.count = n
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}