// ============================================================
// TechPanel tests (#2: research UI — decision (a))
// Exactly one active path, manual start, cost reserved at start,
// progress bar for the active research.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import * as React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { TechPanel } from '../src/components/TechPanel'
import { gameStore } from '../src/store/gameStore'

describe('TechPanel (research UI)', () => {
  beforeEach(() => {
    cleanup()
    gameStore.setState({
      playerResources: { wood: 100, gold: 500 },
      techUi: {
        completed: { economy: 0, military: 0, defense: 0 },
        activePath: null,
        activeProgress: 0,
      },
    })
  })

  it('lists all three research paths with next-tier cost', () => {
    render(<TechPanel />)
    expect(screen.getByText('Economy')).toBeTruthy()
    expect(screen.getByText('Military')).toBeTruthy()
    expect(screen.getByText('Defense')).toBeTruthy()
    // economy tier 1 costs 20 gold
    expect(screen.getAllByText(/20g/).length).toBeGreaterThanOrEqual(1)
  })

  it('starts research on click: gold reserved, path becomes active', () => {
    render(<TechPanel />)
    fireEvent.click(screen.getByRole('button', { name: /economy research/i }))
    expect(gameStore.getState().techUi.activePath).toBe('economy')
    expect(gameStore.getState().playerResources.gold).toBe(480)
  })

  it('shows progress and blocks other paths while researching', () => {
    gameStore.setState({
      techUi: {
        completed: { economy: 0, military: 0, defense: 0 },
        activePath: 'economy',
        activeProgress: 5, // tier 1 takes 10s -> 50%
      },
    })
    render(<TechPanel />)
    expect(screen.getByText(/50%/)).toBeTruthy()
    const militaryBtn = screen.getByRole('button', { name: /military research/i }) as HTMLButtonElement
    expect(militaryBtn.disabled).toBe(true)
  })

  it('disables the start button when gold is insufficient', () => {
    gameStore.setState({ playerResources: { wood: 0, gold: 5 } })
    render(<TechPanel />)
    const btn = screen.getByRole('button', { name: /economy research/i }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
  })
})