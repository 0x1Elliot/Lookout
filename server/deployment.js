import { Readable, Writable } from 'node:stream';
import { isIP } from 'node:net';
import { createApplication } from './application.js';
import { startupFailure, reportStartupFailure } from './startup-diagnostics.js';

function deploymentEnvironment(env) {
  if (env.APP_ORIGIN) return env;
  const candidates = [
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_URL,
  ];
  const host = candidates.find(value => typeof value === 'string'
    && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]+)?$/i.test(value.trim()));
  return host ? { ...env, APP_ORIGIN: `https://${host.trim()}` } : env;
}

function forwardedAddress(headers, vercel) {
  if (!vercel) return 'deployment';
  const forwarded = headers.get('x-vercel-forwarded-for');
  if (!forwarded) return 'deployment';
  for (const candidate of forwarded.split(',')) {
    const address = candidate.trim();
    if (isIP(address)) return address;
  }
  return 'deployment';
}

// Bridge the Web-standard Vercel entry point to the same streaming Node handler
// used locally. Limits, CSRF, authentication and authorization stay in one place.
export function createDeploymentHandler({ env = process.env, initialize = createApplication, log = console.error } = {}) {
  let initialized;
  const deploymentEnv = deploymentEnvironment(env);
  return async function handle(request) {
    let app;
    try {
      if (['NODE_ENV', 'LOOKOUT_MODE', 'LOOKOUT_AUTH'].some(key => !deploymentEnv[key])) {
        throw startupFailure('configuration_missing');
      }
      if (deploymentEnv.NODE_ENV !== 'production' || deploymentEnv.LOOKOUT_MODE !== 'secure' || deploymentEnv.LOOKOUT_AUTH !== 'supabase') {
        throw startupFailure('configuration_invalid');
      }
      initialized ??= initialize(deploymentEnv).catch(error => { initialized = undefined; throw error; });
      app = await initialized;
    } catch (error) {
      reportStartupFailure(error, log);
      return Response.json({error:'Application configuration unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}});
    }
    const url = new URL(request.url);
    if (['/api','/api/index'].includes(url.pathname)) {
      const route = url.searchParams.get('route') ?? '';
      if (!/^[a-z0-9/-]*$/.test(route) || route.includes('..')) return new Response('Not found',{status:404});
      url.pathname = '/api/' + route; url.searchParams.delete('route');
    }
    if (!url.pathname.startsWith('/api/')) return new Response('Not found',{status:404});
    const req = request.body ? Readable.fromWeb(request.body) : Readable.from([]);
    req.url = url.pathname + url.search; req.method = request.method;
    req.headers = Object.fromEntries(request.headers);
    // Vercel overwrites forwarded-for at its trusted ingress. Ignore that header
    // outside Vercel, and never use it to establish account or tenant authority.
    req.socket = {remoteAddress: forwardedAddress(request.headers, deploymentEnv.VERCEL === '1')};
    const headers = new Headers(), chunks = [];
    const res = new Writable({write(chunk,_encoding,done){chunks.push(Buffer.from(chunk));done();}});
    let status = 200;
    res.setHeader = (name,value) => headers.set(name,String(value));
    res.writeHead = (code,values={}) => { status=code; for(const [key,value] of Object.entries(values))headers.set(key,String(value));return res; };
    try {
      await app.handler(req,res);
      if (!res.writableEnded) res.end();
      return new Response(Buffer.concat(chunks),{status,headers});
    } catch {
      return Response.json({error:'Request could not be completed.'},{status:503,headers:{'Cache-Control':'no-store'}});
    }
  };
}
