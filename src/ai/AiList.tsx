// AI-written insights everywhere: each list of rule-based findings is rewritten by the AI automatically when shown.
// The AI only sees the verified findings (aggregate figures). Any AI text containing a number that is not in those
// findings is rejected and the rule-based text stays. Results are cached per unit, period and content.
import { useEffect, useState } from 'react'
import { Rich } from '../ui/rich'
import { aiAvailable, insightsAI } from './client'
import { factTag, resolveFactLine } from './factReferences'

type Result = { bullets?: string[]; error?: string }
const cache = new Map<string, Result>()
const inflight = new Map<string, Promise<Result>>()
let running = 0
const waiting: (() => void)[] = []
async function slot<T>(fn: () => Promise<T>): Promise<T> {
    if (running >= 2) await new Promise<void>((r) => waiting.push(r))
    running++
    try {
        return await fn()
    } finally {
        running--
        waiting.shift()?.()
    }
}

export function rewrite(facts: string[], unit: string, period: string): Promise<Result> {
    const key = `${unit}|${period}|${facts.join('␞')}`
    const hit = cache.get(key)
    if (hit) return Promise.resolve(hit)
    if (!inflight.has(key)) {
        const p = slot(async () => {
            try {
                const r = await insightsAI(facts.map((f, i) => `${factTag(i)} ${f}`), unit, period)
                const lines = (Array.isArray(r.bullets) ? r.bullets : []).slice(0, 6)
                const bullets = lines.map((line) => typeof line === 'string' ? resolveFactLine(line, facts) : null)
                const res: Result = bullets.length && bullets.every((b): b is string => b != null)
                    ? { bullets }
                    : { error: 'AI text could not be verified against the dashboard' }
                cache.set(key, res)
                return res
            } catch (e: any) {
                return { error: e?.message || 'AI unavailable' }
            } finally {
                inflight.delete(key)
            }
        })
        inflight.set(key, p)
    }
    return inflight.get(key)!
}

export function useAiRewrite(items: string[], unit: string, period: string) {
    const [on, setOn] = useState(false)
    const [res, setRes] = useState<{ key: string; r?: Result; busy?: boolean }>({ key: '' })
    const key = `${unit}|${period}|${items.join('␞')}`
    useEffect(() => {
        aiAvailable().then(setOn)
    }, [])
    useEffect(() => {
        if (!on || !items.length) return
        let live = true
        setRes({ key, busy: true })
        rewrite(items.map((x) => x.replace(/\*\*/g, '')), unit, period).then((r) => live && setRes({ key, r }))
        return () => {
            live = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [on, key])
    const cur = res.key === key ? res : { key, busy: on }
    return { on, busy: !!cur.busy, bullets: cur.r?.bullets ?? null, error: cur.r?.error ?? null }
}

/** A findings list: AI-written when available and verified (every number checked against the dashboard), otherwise the
 *  rule-based text. No provider label is shown to users. */
export function AiList({ items, unit, period }: { items: string[]; unit: string; period: string }) {
    const { bullets } = useAiRewrite(items, unit, period)
    return (
        <ul>
            {(bullets ?? items).map((x, i) => (
                <li key={i}>
                    <Rich text={x} />
                </li>
            ))}
        </ul>
    )
}
