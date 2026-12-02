declare module '*/deploy/cloudflare/worker.js' {
    const worker: { fetch: (request: Request, env: any) => Promise<Response> }
    export default worker
}
