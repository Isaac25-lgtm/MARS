// MARS - hosted build with a narrow, same-origin, READ-ONLY gateway to eRegisters (same design as the MNCAH dashboard).
//
// Why: eRegisters sends no CORS headers, so a browser app on another domain cannot call its API directly. This Worker
// serves the app and forwards ONLY the reads the app needs to https://eregisters.health.go.ug, under the signed-in user's
// own eRegisters session (cookie). Nothing is stored here: no credentials, no data, no logs of request bodies.
//
// Allowed:  GET/HEAD of the API paths MARS uses (reads, as the user); POST /api/auth/login (the user's own sign-in);
//           GET /dhis-web-commons-security/logout.action (sign-out; redirected back to the app).
// Patient details: person records (tracker/trackedEntities: names, phone numbers) are refused unless identified display
//           is switched on for MoH hosting (MARS_IDENTIFIED=1). Events never carry names.
// Blocked:  every other write (data values, events, enrollments, metadata, users, ...): 403.
const UPSTREAM = 'https://eregisters.health.go.ug'
const PROXIED = /^\/(api|dhis-web-commons|dhis-web-commons-security)(\/|$)/
const READ_ALLOWED = [
    // analytics: only the aggregate endpoint and aggregate event counts. Line-level analytics (events/query, enrollments,
    // trackedEntities) can return person attributes as columns, so they are refused.
    /^\/api\/(\d+\/)?analytics$/,
    /^\/api\/(\d+\/)?analytics\/events\/aggregate\/[A-Za-z0-9]{11}$/,
    /^\/api\/(\d+\/)?(me|organisationUnits|programs|options|system|systemSettings|userSettings|staticContent|tracker\/events|dataStore|apps|icons|locales|loginConfig|i18n)(\/|$)/,
    /^\/dhis-web-commons\/(menu\/getModules\.action|.*\.(css|js|png|svg|gif|ico|woff2?))$/,
    /^\/dhis-web-commons-security\/logout\.action$/,
]
const IDENTIFIED_READ = /^\/api\/(\d+\/)?tracker\/trackedEntities\/[A-Za-z0-9]{11}$/
const WRITE_ALLOWED = [{ methods: ['POST'], re: /^\/api\/auth\/login$/ }]
const json = (status, message) =>
    new Response(JSON.stringify({ httpStatus: status === 403 ? 'Forbidden' : 'Error', httpStatusCode: status, status: 'ERROR', message }), {
        status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    })
const identified = (env) => env.MARS_IDENTIFIED === '1'

async function proxy(request, env) {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method.toUpperCase()
    if (method === 'OPTIONS') return new Response(null, { status: 204 })
    const read = method === 'GET' || method === 'HEAD'
    if (/%2f|%5c|\.\.|\/\//i.test(url.pathname)) return json(403, 'Request blocked by the MARS gateway.')
    const readOk = READ_ALLOWED.some((re) => re.test(path)) || (identified(env) && IDENTIFIED_READ.test(path))
    if (read ? !readOk : !WRITE_ALLOWED.some((w) => w.methods.includes(method) && w.re.test(path)))
        return json(403, 'MARS is read-only: the request was blocked by the gateway.')
    // events must never be expanded into person details or relationships through the fields parameter
    if (/tracker\/events/.test(path) && /attributes|relationships|enrollment\[|trackedEntity\[|\*|:all|:owner/i.test(url.searchParams.getAll('fields').join(',')))
        return json(403, 'Request blocked by the MARS gateway: patient details are not available.')

    const headers = new Headers()
    for (const h of ['accept', 'accept-language', 'content-type', 'cookie', 'x-requested-with', 'authorization']) {
        const v = request.headers.get(h)
        if (v) headers.set(h, v)
    }
    headers.set('origin', UPSTREAM)
    headers.set('referer', UPSTREAM + '/')
    const upstream = await fetch(UPSTREAM + path + url.search, { method, headers, body: read ? undefined : await request.arrayBuffer(), redirect: 'manual' })

    if (path === '/dhis-web-commons-security/logout.action') {
        const h = new Headers({ location: '/', 'cache-control': 'no-store' })
        for (const c of upstream.headers.getSetCookie?.() || []) h.append('set-cookie', c.replace(/;\s*Domain=[^;]*/i, ''))
        h.append('set-cookie', 'JSESSIONID=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax')
        return new Response(null, { status: 302, headers: h })
    }
    const out = new Headers(upstream.headers)
    out.delete('set-cookie')
    for (const c of upstream.headers.getSetCookie?.() || []) out.append('set-cookie', c.replace(/;\s*Domain=[^;]*/i, ''))
    const loc = out.get('location')
    if (loc) {
        let target = '/'
        try {
            const u = new URL(loc, UPSTREAM)
            if (u.origin === UPSTREAM && !/\/dhis-web-login|login\.action|^\/login/.test(u.pathname)) target = u.pathname + u.search
        } catch {
            target = '/'
        }
        out.set('location', target.startsWith('/') && !target.startsWith('//') ? target : '/')
    }
    out.delete('strict-transport-security')
    out.set('cache-control', 'no-store')
    out.set('x-robots-tag', 'noindex, nofollow')
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out })
}

// ---------------- AI (Ask MARS) ----------------
// The provider key is a Cloudflare secret (DEEPSEEK_API_KEY), never sent to browsers. Only signed-in eRegisters users can
// call these endpoints. Only the user's question and verified aggregate figures are sent: no names, no patient IDs, no
// dates of individual visits. The app's engine computes every number, and the app rejects AI text containing numbers
// that are not in the verified figures, or any claim of resistance or treatment failure.
const DS_URL = 'https://api.deepseek.com'
let MODEL = null
async function pickModel(env) {
    if (env.DEEPSEEK_MODEL) return env.DEEPSEEK_MODEL
    if (MODEL) return MODEL
    try {
        const r = await fetch(DS_URL + '/models', { headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}` } })
        const ids = ((await r.json()).data || []).map((m) => m.id)
        MODEL = ids.find((i) => /chat|flash/i.test(i) && !/reason|r1/i.test(i)) || ids.find((i) => !/reason|r1/i.test(i)) || ids[0] || 'deepseek-chat'
    } catch {
        MODEL = 'deepseek-chat'
    }
    return MODEL
}
async function deepseek(env, messages, maxTokens) {
    const model = await pickModel(env)
    const r = await fetch(DS_URL + '/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages, response_format: { type: 'json_object' }, temperature: 0.1, max_tokens: maxTokens, stream: false }),
    })
    if (!r.ok) throw new Error(`AI service error ${r.status}`)
    const j = await r.json()
    const c = (j.choices && j.choices[0]) || {}
    try {
        return JSON.parse((c.message && c.message.content) || '')
    } catch {
        throw new Error(c.finish_reason === 'length' ? 'AI answer was too long' : 'AI answer was not valid json')
    }
}
async function signedIn(request) {
    const cookie = request.headers.get('cookie') || ''
    if (!/JSESSIONID=/.test(cookie)) return false
    try {
        const me = await fetch(UPSTREAM + '/api/me?fields=id', { headers: { cookie, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' }, redirect: 'manual' })
        return me.status === 200
    } catch {
        return false
    }
}
const HITS = new Map()
function rateLimited(request, path) {
    const key = (request.headers.get('cookie') || '').match(/JSESSIONID=([^;]+)/)?.[1] || request.headers.get('cf-connecting-ip') || 'anon'
    const now = Date.now()
    const k = key + path
    const arr = (HITS.get(k) || []).filter((t) => now - t < 600000)
    arr.push(now)
    HITS.set(k, arr)
    if (HITS.size > 5000) HITS.clear()
    return arr.length > 40 // per 10 minutes
}
/** A calendar day: never needed for aggregate statements. */
const DAY_DATE = /\b\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(\s+\d{4})?\b|\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/i
/** Text that reads like an individual case or carries an identifier is never sent to the provider. */
const caseLike = (t) => DAY_DATE.test(String(t)) || /\bMARS-[A-Z0-9]{8}\b|\b(mrs?|ms|aged \d+|\d+[- ]years?[- ]old|(she|he) (was|had|came|tested)|ip ?no|nin|opd ?(no|number)|patient name)\b/i.test(String(t))
const redact = (q) =>
    String(q)
        .replace(new RegExp(DAY_DATE.source, 'gi'), '[date removed]')
        .replace(/\bMARS-[A-Z0-9]{8}\b/gi, '[removed]')
        .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[removed]')
        .replace(/\bC[MF][A-Z0-9]{12}\b/gi, '[removed]')
        .replace(/(\+?256|0)\s?7\d{2}\s?\d{3}\s?\d{3}/g, '[removed]')
        .replace(/\b\d{6,}\b/g, '[removed]')
        .replace(/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{11}\b/g, '[removed]')
async function readLimited(request, max) {
    const len = Number(request.headers.get('content-length') || 0)
    if (len > max) return null
    const text = await request.text()
    return text.length > max ? null : text
}
const ok = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const BOUNDARY = `Never say or imply that antimalarial resistance, treatment failure, recrudescence or a "hotspot" is present or confirmed: routine records cannot show that. A patient who tests positive again "needs a look"; it can also be a new infection, a missed dose, or an RDT that stays positive after cure. Do not give clinical or treatment advice.`
const INSIGHT_SYSTEM = `You write short, clear insights for Uganda Ministry of Health malaria programme staff from VERIFIED dashboard facts.
Each fact starts with a reference such as [[fact:2]]. To include a quantitative finding, return that exact reference as the entire bullet. The dashboard supplies the original finding. Use qualitative wording for any suggested action. Do not write numbers or quantities in words. Refer only to supplied evidence and do not name individuals. ${BOUNDARY}
Return JSON with a "bullets" array of strings, for example {"bullets":["[[fact:2]]","Follow up facilities where many patients test positive again."]}.`
const ASK_SYSTEM = `You are Ask MARS, answering a malaria programme officer's question from VERIFIED dashboard facts about one place and period.
Each fact starts with a reference such as [[fact:2]]. Answer in 1 to 4 short lines. A line that states a figure must be exactly one fact reference and nothing else. Other lines must contain no numbers and no quantities in words. If the facts do not answer the question, say so in one line without numbers. ${BOUNDARY}
Return JSON: {"answer":["[[fact:1]]","..."]}.`

async function handleAI(request, env, path) {
    if (path === '/ai/status') return ok({ enabled: !!env.DEEPSEEK_API_KEY })
    if (path !== '/ai/insights' && path !== '/ai/ask') return ok({ error: 'not found' }, 404)
    if (!env.DEEPSEEK_API_KEY) return ok({ error: 'AI not configured' }, 503)
    if (request.method !== 'POST') return ok({ error: 'method' }, 405)
    if (!(await signedIn(request))) return ok({ error: 'Sign in to eRegisters first.' }, 401)
    if (rateLimited(request, path)) return ok({ error: 'Too many requests - please wait a few minutes.' }, 429)
    const raw = await readLimited(request, 40000)
    if (raw == null) return ok({ error: 'request too large' }, 413)
    let body
    try {
        body = JSON.parse(raw)
    } catch {
        return ok({ error: 'bad json' }, 400)
    }
    if ([body.unit, body.period].some((x) => x && caseLike(String(x)))) return ok({ error: 'request rejected: case-like text' }, 400)
    const facts = (Array.isArray(body.facts) ? body.facts : []).map((f) => String(f).slice(0, 600)).filter((f) => !caseLike(f)).map(redact).slice(0, 30)
    const head = `Place: ${redact(String(body.unit || '').slice(0, 120))}\nPeriod: ${redact(String(body.period || '').slice(0, 120))}\nVerified facts:\n- ${facts.join('\n- ')}`
    try {
        if (path === '/ai/insights') return ok(await deepseek(env, [{ role: 'system', content: INSIGHT_SYSTEM }, { role: 'user', content: head }], 700))
        const q = String(body.question || '').slice(0, 400)
        if (caseLike(q)) return ok({ answer: ['I can only answer questions about aggregate figures, not about individual patients.'] })
        return ok(await deepseek(env, [{ role: 'system', content: ASK_SYSTEM }, { role: 'user', content: `${head}\n\nQuestion: ${redact(q)}` }], 500))
    } catch (e) {
        return ok({ error: (e && e.message) || 'AI request failed' }, 502)
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        if (url.hostname.startsWith('www.')) {
            url.hostname = url.hostname.slice(4)
            return Response.redirect(url.toString(), 301)
        }
        if (url.pathname === '/mars/config') return ok({ identified: identified(env), hmisCheck: env.MARS_HMIS_CHECK === '1' })
        if (url.pathname.startsWith('/ai/')) return handleAI(request, env, url.pathname)
        if (PROXIED.test(url.pathname)) {
            try {
                return await proxy(request, env)
            } catch {
                return json(502, 'eRegisters could not be reached. Please try again.')
            }
        }
        // static site: reads only. A native form POST (sign-in page without its script) is bounced back to the sign-in page.
        if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 303, headers: { location: '/signin.html', 'cache-control': 'no-store' } })
        const isPage = request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')
        if (isPage) {
            const cookie = request.headers.get('cookie') || ''
            let ok200 = false
            if (/JSESSIONID=/.test(cookie)) {
                try {
                    const me = await fetch(UPSTREAM + '/api/me?fields=id', { headers: { cookie, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' }, redirect: 'manual' })
                    ok200 = me.status === 200
                } catch {
                    ok200 = true // eRegisters unreachable: let the app show its own error rather than a sign-in loop
                }
            }
            if (!ok200) return Response.redirect(new URL('/signin.html', url).toString(), 302)
        }
        const res = await env.ASSETS.fetch(request)
        const h = new Headers(res.headers)
        h.set('x-robots-tag', 'noindex, nofollow')
        h.set('x-content-type-options', 'nosniff')
        h.set('referrer-policy', 'same-origin')
        h.set('x-frame-options', 'SAMEORIGIN')
        const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
        if ((res.headers.get('content-type') || '').includes('text/html'))
            return new HTMLRewriter().on('meta[name="dhis2-base-url"]', { element: (el) => el.setAttribute('content', url.origin) }).transform(out)
        return out
    },
}
