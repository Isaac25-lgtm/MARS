// Quantitative text comes from complete dashboard facts, never from model-written numeric clauses. AI text that claims
// resistance or treatment failure is rejected outright: routine data can only say a pattern "needs a look".
const labels = /\b(?:HMIS ?105|HMIS ?033b|B\/s|DHA-PPQ|ACTs?)\b/gi
const quantities = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|trillions?|half|halves|thirds?|quarters?|single|double|twice|triple|dozens?|once|first|second|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/i
/** Claims routine data can never support (MARS scientific boundary). */
export const PROHIBITED = /resistan|treatment failures?|failed treatment|failure of treatment|drugs? (?:has|have|is|are)? ?(?:stopped|not) working|(?:not|no longer) working|recrudescen|reinfection (?:is )?confirmed|confirmed (?:case|reinfection)|hot ?spots?/i

export const factTag = (index: number) => `[[fact:${index + 1}]]`

export function qualitativeText(text: string): boolean {
    const prose = text.normalize('NFKC').replace(labels, '').replace(/\b(?:next|this|previous|each|last|reporting|coming) (?:month|quarter)\b/gi, 'period')
    return (
        !PROHIBITED.test(prose) &&
        !/[\p{N}%‰‱]/u.test(prose) &&
        !/[\p{Nl}\p{No}]/u.test(text) &&
        !quantities.test(prose) &&
        !/\[\[|\]\]|\b(?:a|an) (?:case|patient)\b/i.test(prose)
    )
}

export function resolveFactLine(text: string, facts: readonly string[], allowedFacts?: ReadonlySet<string>): string | null {
    const line = text.trim()
    const tag = /^\[\[fact:([1-9][0-9]*)\]\]$/.exec(line)
    const fact = tag ? facts[Number(tag[1]) - 1] : facts.find((item) => item === line)
    if (fact !== undefined) return !allowedFacts || allowedFacts.has(fact) ? fact : null
    return line && qualitativeText(line) ? line : null
}
