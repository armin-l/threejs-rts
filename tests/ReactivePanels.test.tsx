// ============================================================
// #59 regression: SettingsPanel and BuildMenu must react to store
// changes WITHOUT a parent re-render. They used to read
// gameStore.getState() once per render (SettingsPanel.tsx:85,
// BuildMenu.tsx:59), so they only updated when App's own
// subscriptions (wood/gold/phase/winner/reason, main.tsx:678-682)
// forced a parent re-render. Opening settings with ',' therefore
// raced the first resource deposit (~35 s) against the 15 s E2E
// timeout — gameplay.spec.ts:155/:734 — and arming build mode
// never showed "Placing: …" without a coincidental re-render
// (gameplay.spec.ts:176). Rendered in isolation here: there is no
// parent at all, so every update must come from the component's
// own subscription. Same pattern as the #36 selector refactor.
// ============================================================
import * as React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import { gameStore } from '../src/store/gameStore'
import { SettingsPanel } from '../src/components/SettingsPanel'
import { BuildMenu } from '../src/components/BuildMenu'

describe('#59 reactive panels', () => {
  beforeEach(() => {
    cleanup()
    // Deterministic preconditions — not depending on resetMatch's scope.
    gameStore.setState({
      settingsOpen: false,
      buildMode: null,
      playerResources: { wood: 0, gold: 0 },
    })
  })

  it('SettingsPanel appears the moment settingsOpen flips (no parent re-render)', () => {
    render(<SettingsPanel />)
    expect(document.getElementById('rts-settings-panel')).toBeNull()
    act(() => { gameStore.getState().toggleSettings() })
    expect(document.getElementById('rts-settings-panel')).not.toBeNull()
  })

  it('SettingsPanel reflects a settings change while open', () => {
    render(<SettingsPanel />)
    act(() => { gameStore.getState().toggleSettings() })
    act(() => { gameStore.getState().setSound({ muted: true }) })
    const muted = screen.getByLabelText('Muted') as HTMLInputElement
    expect(muted.checked).toBe(true)
  })

  it('BuildMenu mill button enables when resources arrive', () => {
    render(<BuildMenu />)
    const mill = screen.getByRole('button', { name: /^Mill/ }) as HTMLButtonElement
    expect(mill.disabled).toBe(true) // start: 0 wood / 0 gold, mill costs 25w/15g
    act(() => {
      gameStore.getState().gatherWood(100)
      gameStore.getState().gatherGold(50)
    })
    expect(mill.disabled).toBe(false)
  })

  it('BuildMenu shows "Placing: Mill" when buildMode is armed', () => {
    render(<BuildMenu />)
    act(() => {
      gameStore.getState().gatherWood(100)
      gameStore.getState().gatherGold(50)
    })
    act(() => { gameStore.getState().setBuildMode('mill') })
    expect(screen.getByText(/Placing:/)).toBeTruthy()
  })
})