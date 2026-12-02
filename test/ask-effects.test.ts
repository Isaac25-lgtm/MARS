import { expect, it, vi } from 'vitest'
import Ask from '../src/ui/Ask'

const { effects, scrollTo } = vi.hoisted(() => ({
    effects: [] as (() => unknown)[],
    scrollTo: vi.fn(() => Promise.resolve()),
}))

vi.mock('react', async (original) => ({
    ...await original<typeof import('react')>(),
    useEffect: (effect: () => unknown) => effects.push(effect),
    useState: (value: unknown) => [value, vi.fn()],
    useRef: () => ({ current: { scrollTo, scrollHeight: 100 } }),
}))
vi.mock('../src/ui/store', () => ({ useStore: () => ({ ds: { units: {} } }) }))

it('does not give React the return value of the browser scroll operation as effect cleanup', () => {
    Ask()
    for (const effect of effects) expect(effect()).toBeUndefined()
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 })
})
