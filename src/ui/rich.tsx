import React from 'react'

/** Renders text with **bold** markers. */
export function Rich({ text }: { text: string }) {
    const parts = text.split(/(\*\*[^*]+\*\*)/g)
    return <>{parts.map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <React.Fragment key={i}>{p}</React.Fragment>))}</>
}
