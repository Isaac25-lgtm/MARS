// Rotating real-world photo backdrop (Pexels licence; see deploy/cloudflare/bg/SOURCES.md): slow crossfade with a gentle
// zoom under a dark-green overlay. Each image is fetched just before it is shown. Where the photos are not served
// (e.g. the app installed inside eRegisters), the plain dark-green background remains.
import { useEffect, useState } from 'react'

const PICS: [string, string][] = [
    ['./bg/1.jpg', '50% 30%'], ['./bg/2.jpg', '40% 40%'], ['./bg/3.jpg', '55% 45%'], ['./bg/4.jpg', '50% 25%'],
    ['./bg/5.jpg', '60% 40%'], ['./bg/6.jpg', '50% 50%'], ['./bg/7.jpg', '55% 45%'],
]
const loaded = new Set<number>()
const preload = (k: number) =>
    new Promise<boolean>((res) => {
        if (loaded.has(k)) return res(true)
        const im = new Image()
        im.onload = () => (loaded.add(k), res(true))
        im.onerror = () => res(false)
        im.src = PICS[k][0]
    })

export function PhotoBackdrop() {
    const [cur, setCur] = useState(-1)
    useEffect(() => {
        let live = true
        let i = 0
        preload(0).then((ok) => live && ok && setCur(0))
        const id = setInterval(async () => {
            if (document.hidden) return
            const n = (i + 1) % PICS.length
            if (await preload(n)) {
                i = n
                if (live) setCur(n)
            }
        }, 7000)
        return () => {
            live = false
            clearInterval(id)
        }
    }, [])
    useEffect(() => {
        if (cur >= 0) void preload((cur + 1) % PICS.length)
    }, [cur])
    return (
        <div className="photo-bg" aria-hidden="true">
            {PICS.map(([src, pos], k) =>
                loaded.has(k) ? <div key={k} className={`sl ${k === cur ? 'on' : ''}`} style={{ backgroundImage: `url(${src})`, backgroundPosition: pos }} /> : null
            )}
        </div>
    )
}
