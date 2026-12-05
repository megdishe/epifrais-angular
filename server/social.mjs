import { SignJWT, jwtVerify, createRemoteJWKSet } from 'jose';

const providers = {
  google: {
    issuer: 'https://accounts.google.com', authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token', keys: 'https://www.googleapis.com/oauth2/v3/certs',
  },
  apple: {
    issuer: 'https://appleid.apple.com', authorize: 'https://appleid.apple.com/auth/authorize',
    token: 'https://appleid.apple.com/auth/token', keys: 'https://appleid.apple.com/auth/keys',
  },
};
const keySets = new Map();
const encode = value => new TextEncoder().encode(value);
const random = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const flowCookie = (value, age) => '__Host-epi_flow=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
function redirect(location, cookie) {
  return new Response(null, {status:303, headers:{Location:location, 'Set-Cookie':cookie,
    'Referrer-Policy':'no-referrer', 'Cache-Control':'no-store'}});
}
export function availableProviders(env) {
  return Object.keys(providers).filter(p => env[p.toUpperCase() + '_CLIENT_ID'] && env[p.toUpperCase() + '_CLIENT_SECRET']);
}
export async function social(req, env, provider, action, openSession) {
  const url = new URL(req.url);
  const config = providers[provider];
  const failure = () => redirect('/?auth=retry', flowCookie('', 0));
  if (req.method !== 'GET' || url.protocol !== 'https:' || !availableProviders(env).includes(provider)) return failure();
  const id = env[provider.toUpperCase() + '_CLIENT_ID'];
  const secret = env[provider.toUpperCase() + '_CLIENT_SECRET'];
  const callback = url.origin + '/api/auth/' + provider + '/callback';
  const signingKey = new Uint8Array(await crypto.subtle.digest('SHA-256', encode('epifrais-oidc-flow:' + secret)));
  try {
    if (action === 'start') {
      const state = random(), nonce = random(), verifier = random();
      const flow = await new SignJWT({state, nonce, verifier})
        .setProtectedHeader({alg:'HS256'}).setAudience(callback).setIssuedAt().setExpirationTime('10m').sign(signingKey);
      const target = new URL(config.authorize);
      target.search = new URLSearchParams({client_id:id, redirect_uri:callback, response_type:'code', state, nonce}).toString();
      if (provider === 'google') {
        target.searchParams.set('scope','openid');
        const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encode(verifier)));
        target.searchParams.set('code_challenge',btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''));
        target.searchParams.set('code_challenge_method','S256');
      } else {
        target.searchParams.set('response_mode','query');
      }
      return redirect(target.href, flowCookie(flow, 600));
    }
    const flow = req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-epi_flow=([^;]+)/)?.[1];
    if (!flow || !url.searchParams.get('code')) return failure();
    const {payload} = await jwtVerify(flow, signingKey, {algorithms:['HS256'], audience:callback});
    if (payload.state !== url.searchParams.get('state')) return failure();
    const body = new URLSearchParams({client_id:id, client_secret:secret, grant_type:'authorization_code',
      code:url.searchParams.get('code'), redirect_uri:callback});
    if (provider === 'google') body.set('code_verifier',payload.verifier);
    const exchange = await fetch(config.token,{method:'POST',body, redirect:'error'});
    if (!exchange.ok) return failure();
    const {id_token} = await exchange.json();
    if (!keySets.has(provider)) keySets.set(provider,createRemoteJWKSet(new URL(config.keys)));
    const {payload:claims} = await jwtVerify(id_token,keySets.get(provider),{
      algorithms:['RS256'], issuer:config.issuer, audience:id, requiredClaims:['sub','nonce','iat','exp'],
    });
    if (typeof claims.sub !== 'string' || !claims.sub || claims.nonce !== payload.nonce ||
        (claims.azp && claims.azp !== id) || (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== id)) return failure();
    const sessionCookie = await openSession(provider,claims.sub);
    const done = redirect('/?carnet=1',flowCookie('',0));
    done.headers.append('Set-Cookie',sessionCookie);
    return done;
  } catch {
    return failure();
  }
}
