/**
 * #66: Aggro/retaliation rules as a PURE function — testable without a
 * store. Before this layer CombatSystem only acted on units whose action
 * was already 'attacking': an attacked idle unit was shot to death without
 * ever fighting back, and gatherers stood still while being harvested.
 *
 * The rule (applied by the store when a hit lands, see simulationWarPhases):
 * - Only PASSIVE units take aggro: idle, gathering, or moving toward a node
 *   on auto-gather. Units that are 'attacking' (busy fighting), hold a live
 *   combat target, are 'returning' (a gatherer already fleeing home) or run
 *   an explicit move order (noAutoGather — classic RTS move orders win over
 *   retaliation) keep their course. This also prevents aggro ping-pong: a
 *   fighting unit never re-targets mid-duel.
 * - Combat-capable units (anything not in `gathererTypes`) RETALIATE:
 *   they get an attack order against the attacker (same machinery as the
 *   player's attack command, incl. the #12 faction guard).
 * - Gatherers FLEE: the store routes them to their nearest base by
 *   reusing the 'returning' branch (deposit on arrival), with the node
 *   target cleared so they do not walk back into the danger zone.
 * - Symmetric for both factions: the rule knows nothing about player vs
 *   AI — any unit hit by an enemy may react.
 * - Dead things do not react: a subject at hp <= 0 (this hit killed it)
 *   or a dead/dying attacker (threat gone) yields 'none'.
 */

/** Minimal shape the rule needs — store entities and test doubles both fit. */
export interface AggroSubject {
  id: string
  type: string
  faction: string
  unitType?: string
  action?: string
  targetId?: string | null
  /** True = explicit ground-move order (auto-gather transit leaves it false). */
  noAutoGather?: boolean
  hp: number
  dying?: boolean
}

export type AggroDecision =
  | { kind: 'none' }
  | { kind: 'retaliate'; targetId: string }
  | { kind: 'flee' }

export function decideAggro(
  subject: AggroSubject | undefined,
  attacker: AggroSubject | undefined,
  gathererTypes: ReadonlySet<string>,
): AggroDecision {
  // The victim must be a living unit.
  if (!subject || subject.type !== 'unit' || subject.dying || subject.hp <= 0) return { kind: 'none' }
  // The attacker must be a living threat (a dead archer's arrow does not
  // start a feud — the threat is already gone).
  if (!attacker || attacker.dying || attacker.hp <= 0) return { kind: 'none' }
  // #12 boundary: allies never take aggro from each other.
  if (attacker.faction === subject.faction) return { kind: 'none' }

  const action = subject.action ?? 'idle'
  // Busy units keep their course (see header): already fighting, already
  // running home, or holding a live combat target (a chase in progress).
  if (action === 'attacking' || action === 'returning') return { kind: 'none' }
  if (subject.targetId) return { kind: 'none' }
  if (action === 'moving') {
    // An explicit move order wins over retaliation (classic RTS semantics).
    // Auto-gather transit (no explicit order) stays passive: a gatherer
    // en route to its node must flee too, not just one mid-harvest.
    if (subject.noAutoGather) return { kind: 'none' }
  }
  // React only from genuinely passive states.
  if (action !== 'idle' && action !== 'gathering' && action !== 'moving') return { kind: 'none' }

  if (subject.unitType && gathererTypes.has(subject.unitType)) return { kind: 'flee' }
  return { kind: 'retaliate', targetId: attacker.id }
}