// MARS - hosted build with a narrow, same-origin, READ-ONLY gateway to eRegisters (same design as the MNCAH dashboard).
//
// Why: eRegisters sends no CORS headers, so a browser app on another domain cannot call its API directly. This Worker
// serves the app and forwards ONLY the reads the app needs to https://eregisters.health.go.ug, under the signed-in user's
// own eRegisters session (cookie). Nothing is stored here: no credentials, no data, no logs of request bodies.
//
// Allowed:  GET/HEAD of the API paths MARS uses (reads, as the user); POST /api/auth/login (the user's own sign-in);
//           GET /dhis-web-commons-security/logout.action (sign-out; redirected back to the app).
// Patient details: person records (tracker/trackedEntities: names, phone numbers) are refused unless identified display
//           is switched on (MARS_IDENTIFIED=1). Then one person, or up to 50 listed people with exact parameters
//           (their attributes only), may be read. Events never carry names.
// Blocked:  every other write (data values, events, enrollments, metadata, users, ...): 403.
import { ANTIMALARIALS, DE, DETAIL, HIDDEN_RESULTS, HMIS105, MALARIA_TESTS, PROGRAM, STAGES, STOCK } from '../../src/config/eregisters.ts'

const UPSTREAM = 'https://eregisters.health.go.ug'
const PROXIED = /^\/(api|dhis-web-commons|dhis-web-commons-security)(\/|$)/
const HMIS_ANALYTICS = /^\/api\/(\d+\/)?analytics$/
const EVENT_ANALYTICS = new RegExp('^/api/(\\d+/)?analytics/events/aggregate/' + PROGRAM + '$')
const EVENTS = /^\/api\/(\d+\/)?tracker\/events$/
const READ_ALLOWED = [
    HMIS_ANALYTICS, EVENT_ANALYTICS, EVENTS,
    /^\/api\/(\d+\/)?(me|organisationUnits|options|system\/info|systemSettings|userSettings|staticContent|apps|icons|locales|loginConfig|i18n)$/,
    /^\/api\/(\d+\/)?(me\/dashboard|systemSettings\/(keyCustomTranslationsEnabled|applicationTitle|helpPageLink)|dataStore\/custom-translations\/controller|staticContent\/logo_banner)$/,
    new RegExp('^/api/(\\d+/)?programs/' + PROGRAM + '$'),
    /^\/dhis-web-commons\/(menu\/getModules\.action|.*\.(css|js|png|svg|gif|ico|woff2?))$/,
    /^\/dhis-web-commons-security\/logout\.action$/,
]
const IDENTIFIED_READ = /^\/api\/(\d+\/)?tracker\/trackedEntities\/[A-Za-z0-9]{11}$/
const PEOPLE = /^\/api\/(\d+\/)?tracker\/trackedEntities$/
const PERSON_FIELDS = 'trackedEntity,attributes[attribute,displayName,value]'
const PEOPLE_MAX = 50
const WRITE_ALLOWED = [{ methods: ['POST'], re: /^\/api\/auth\/login$/ }]
const json = (status, message) =>
    new Response(JSON.stringify({ httpStatus: status === 403 ? 'Forbidden' : 'Error', httpStatusCode: status, status: 'ERROR', message }), {
        status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    })
const identified = (env) => env.MARS_IDENTIFIED === '1'
const labType = `${STAGES.lab}.${DE.testType}`
const labResult = `${STAGES.lab}.${DE.result}`
const malariaTypes = Object.keys(MALARIA_TESTS).join(';')
// Event counts use exact filters only (grouping by option-set fields crashes DHIS2 2.43.3): a malaria test type, then
// optionally one result: exactly Positive, a species option ("Positive – …"), or exactly Negative.
const labFilters = new Set([
    ...Object.keys(MALARIA_TESTS).map((code) => `${labType}:EQ:${code}`),
    `${labResult}:EQ:Positive`, `${labResult}:LIKE:Positive –`, `${labResult}:EQ:Negative`,
])
const hmisFields = new Set([
    ...Object.values(STOCK).flatMap(({ consumed, daysOut, onHand }) => [consumed, daysOut, onHand]),
    `${HMIS105.commoditiesDataset}.ACTUAL_REPORTS`, HMIS105.confirmed,
])
const eventFields = new Set([
    'event',
    'event,trackedEntity,orgUnit,occurredAt,dataValues[dataElement,value]',
    'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]',
])
const uid = /^[A-Za-z][A-Za-z0-9]{10}$/

function analyticsAllowed(params, events) {
    const allowed = new Set(['dimension', 'skipMeta', ...(events ? ['stage', 'outputType', 'filter'] : [])])
    const dimensions = new Set()
    for (const [key, value] of params) {
        if (!allowed.has(key)) return false
        if (key === 'dimension' || key === 'filter') continue
        if (params.getAll(key).length !== 1) return false
        if (key === 'stage' && value !== STAGES.lab && value !== STAGES.visit) return false
        if (key === 'outputType' && value !== 'EVENT') return false
        if (key === 'skipMeta' && value !== 'true') return false
    }
    // The DHIS2 App Platform serializes array queries as comma-separated parameters.
    for (const value of params.getAll('dimension').flatMap((part) => part.split(','))) {
        const [type, items, extra] = value.split(':')
        if (dimensions.has(type)) return false
        dimensions.add(type)
        if (extra !== undefined) return false
        if (type === 'ou' && items?.split(';').every((x) => x === 'LEVEL-6' || uid.test(x))) continue
        if (type === 'pe' && items?.split(';').every((x) => /^20\d{2}(0[1-9]|1[0-2])$/.test(x))) continue
        if (!events && type === 'dx' && items?.split(';').every((x) => hmisFields.has(x))) continue
        return false
    }
    // filters (event counts on the laboratory stage only): exact known values, at most one test type and one result
    const filters = params.getAll('filter').flatMap((part) => part.split(','))
    if (filters.length) {
        if (!events || params.get('stage') !== STAGES.lab || filters.length > 2 || !filters.every((f) => labFilters.has(f))) return false
        if (filters.filter((f) => f.startsWith(labType)).length !== 1 || filters.filter((f) => f.startsWith(labResult)).length > 1) return false
    }
    return dimensions.has('ou') && dimensions.has('pe') && (events ? params.has('stage') : dimensions.has('dx'))
}

function eventsAllowed(params) {
    const allowed = new Set(['program', 'programStage', 'orgUnit', 'orgUnitMode', 'occurredAfter', 'occurredBefore', 'filter', 'updatedAfter', 'trackedEntity', 'fields', 'page', 'pageSize', 'totalPages', 'order'])
    for (const key of params.keys()) if (!allowed.has(key) || params.getAll(key).length !== 1) return false
    if (params.get('program') !== PROGRAM || !eventFields.has(params.get('fields'))) return false
    const person = params.get('trackedEntity')
    if (person) return uid.test(person) && !params.has('programStage') && !params.has('filter')
    const stage = params.get('programStage')
    const filter = params.get('filter') || ''
    return uid.test(params.get('orgUnit') || '') && params.get('orgUnitMode') === 'DESCENDANTS' &&
        ((stage === STAGES.lab && filter === `${DE.testType}:in:${malariaTypes}`) ||
            (stage === STAGES.medicine && filter === `${DE.medicine}:in:${Object.keys(ANTIMALARIALS).join(';')}`))
}

/** Names of listed patients (identified display only): exact UIDs, this program, attributes only, at most 50. */
function peopleAllowed(params) {
    const allowed = new Set(['trackedEntities', 'program', 'fields', 'pageSize'])
    for (const key of params.keys()) if (!allowed.has(key) || params.getAll(key).length !== 1) return false
    const ids = (params.get('trackedEntities') || '').split(',')
    const size = params.get('pageSize')
    return params.get('program') === PROGRAM && params.get('fields') === PERSON_FIELDS && ids.length >= 1 && ids.length <= PEOPLE_MAX &&
        ids.every((x) => uid.test(x)) && new Set(ids).size === ids.length && (size == null || (/^\d+$/.test(size) && +size >= ids.length && +size <= PEOPLE_MAX))
}

const journeyFields = {
    [STAGES.visit]: new Set([DE.diagnosis, DETAIL.age, DETAIL.weight, DETAIL.temperature, DETAIL.symptoms, DETAIL.patientType,
        DETAIL.referralIn, DETAIL.transferIn, DETAIL.emergency, DETAIL.outcome, DETAIL.ward, DETAIL.admitted, DETAIL.discharged,
        DETAIL.ipdStatus, DETAIL.dischargeDx, DETAIL.transfusion]),
    [STAGES.lab]: new Set([DE.parent, DE.testType, DE.result, DETAIL.specimenRejected]),
    [STAGES.medicine]: new Set([DE.parent, DE.medicine, DE.qtyGiven, DE.qtyPrescribed, DE.notDispensedReason,
        DETAIL.dose, DETAIL.frequency, DETAIL.duration]),
}
const districtFields = {
    [STAGES.lab]: new Set([DE.parent, DE.testType, DE.result]),
    [STAGES.medicine]: new Set([DE.parent, DE.medicine, DE.qtyGiven, DE.qtyPrescribed]),
}

// Apply the projection before the response enters browser memory. Anonymous display: a journey keeps only the fields
// MARS shows and sensitive results are withheld. Identified display (owner, 4 Dec 2026: "dont strip anything"): a
// journey keeps every recorded value. District pulls always keep only the fields MARS calculates with (size and cache).
export function projectEvents(page, params, showAll = false) {
    const journey = params.has('trackedEntity')
    const project = e => {
        const event = { event: e.event }
        if (params.get('fields') === 'event') return event
        const stage = journey ? e.programStage : params.get('programStage')
        const fields = (journey ? journeyFields : districtFields)[stage]
        const values = e.dataValues ?? []
        const types = values.filter(d => d.dataElement === DE.testType)
        const type = types.length === 1 ? String(types[0].value || '').trim() : ''
        const visibleResult = type && (showAll || !HIDDEN_RESULTS.test(type))
        return { ...event, ...(journey ? { programStage: stage } : { trackedEntity: e.trackedEntity }),
            orgUnit: e.orgUnit, occurredAt: e.occurredAt,
            dataValues: values.filter(d => (journey && showAll) || (fields?.has(d.dataElement) && (d.dataElement !== DE.result || visibleResult)))
                .map(({ dataElement, value }) => ({ dataElement, value })),
        }
    }
    const out = { total: page.total, page: page.page, pageCount: page.pageCount, pageSize: page.pageSize }
    if (page.pager) {
        const { total, page: number, pageSize, pageCount } = page.pager
        out.pager = { total, page: number, pageSize, pageCount }
    }
    for (const key of ['instances','events']) if (Array.isArray(page[key])) out[key] = page[key].map(project)
    return out
}

async function proxy(request, env) {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method.toUpperCase()
    const read = method === 'GET' || method === 'HEAD'
    if (/%2f|%5c|\.\.|\/\//i.test(url.pathname)) return json(403, 'Request blocked by the MARS gateway.')
    const readOk = READ_ALLOWED.some((re) => re.test(path)) || (identified(env) && (IDENTIFIED_READ.test(path) || PEOPLE.test(path)))
    if (read ? !readOk : !WRITE_ALLOWED.some((w) => w.methods.includes(method) && w.re.test(path)))
        return json(403, 'MARS is read-only: the request was blocked by the gateway.')
    if ((HMIS_ANALYTICS.test(path) && !analyticsAllowed(url.searchParams, false)) ||
        (EVENT_ANALYTICS.test(path) && !analyticsAllowed(url.searchParams, true)) ||
        (EVENTS.test(path) && !eventsAllowed(url.searchParams)) ||
        (PEOPLE.test(path) && !peopleAllowed(url.searchParams)))
        return json(403, 'The query is outside MARS reporting access.')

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
    if (method === 'GET' && EVENTS.test(path) && upstream.status === 200) {
        const page = projectEvents(await upstream.json(), url.searchParams, identified(env))
        for (const key of ['content-length', 'content-encoding', 'etag']) out.delete(key)
        out.set('content-type', 'application/json')
        return new Response(JSON.stringify(page), { status: 200, headers: out })
    }
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out })
}

// External forwarding stays disabled until aggregate provenance can be verified server-side.
const ok = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        if (url.hostname.startsWith('www.')) {
            url.hostname = url.hostname.slice(4)
            return Response.redirect(url.toString(), 301)
        }
        if (url.pathname === '/mars/config') return ok({ identified: identified(env), hmisCheck: env.MARS_HMIS_CHECK === '1' })
        if (url.pathname === '/ai/status') return ok({ enabled: false })
        if (url.pathname === '/ai/ask' || url.pathname === '/ai/insights') return ok({ error: 'External AI unavailable' }, 503)
        if (url.pathname.startsWith('/ai/')) return ok({ error: 'not found' }, 404)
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
