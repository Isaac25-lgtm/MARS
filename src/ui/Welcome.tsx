// "Welcome, <account name>": shown once per sign-in, after the dashboard has loaded, then fades away.
// Once = once per browser tab session, and again after each fresh sign-in on the branded sign-in page (it sets
// sessionStorage 'mncah:signedIn'). Click or Escape closes it early.
import { useEffect, useState } from 'react'

const SEEN = 'mncah:welcomed'
const FRESH = 'mncah:signedIn'

function shouldShow(user: string) {
    try {
        const fresh = sessionStorage.getItem(FRESH) === '1'
        const seen = sessionStorage.getItem(SEEN) === user
        sessionStorage.removeItem(FRESH)
        sessionStorage.setItem(SEEN, user)
        return fresh || !seen
    } catch {
        return true
    }
}

export function WelcomePopup({ name, user, area }: { name: string; user: string; area?: string }) {
    const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(() => (shouldShow(user) ? 'in' : 'gone'))
    useEffect(() => {
        if (phase !== 'in') return
        const t1 = setTimeout(() => setPhase('out'), 3800)
        const k = (e: KeyboardEvent) => e.key === 'Escape' && setPhase('out')
        document.addEventListener('keydown', k)
        return () => {
            clearTimeout(t1)
            document.removeEventListener('keydown', k)
        }
    }, [phase])
    useEffect(() => {
        if (phase !== 'out') return
        const t = setTimeout(() => setPhase('gone'), 700)
        return () => clearTimeout(t)
    }, [phase])
    if (phase === 'gone') return null
    return (
        <div className={`welcome-pop no-export ${phase}`} role="status" aria-live="polite" onClick={() => setPhase('out')}>
            <div className="wp-card">
                <div className="flagbar" aria-hidden="true" />
                <img src="./moh-emblem.png" alt="" width={64} height={64} />
                <span className="wp-hi">Welcome</span>
                <b className="wp-name">{name}</b>
                {area && <span className="wp-sub">{area} · your dashboard is ready</span>}
            </div>
        </div>
    )
}
