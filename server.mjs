/**
 * Minimal OpenID Connect (OIDC) relying party — documentation / teaching example.
 *
 * Flow (Authorization Code + PKCE):
 *   1. GET /              → sign-in page (HTML from frontend/)
 *   2. GET /auth          → redirect to IdP; store PKCE verifier + state in memory, session id in cookie
 *   3. IdP authenticates user, redirects to GET /callback?code=...&state=...
 *   4. GET /callback      → exchange code for tokens; optional UserInfo; render welcome page
 *
 * Layout:
 *   - This file: HTTP + OIDC only (no HTML strings).
 *   - frontend/: HTML + CSS; {{PLACEHOLDERS}} filled by renderTemplate() (HTML-escaped).
 *
 * @see https://openid.net/specs/openid-connect-core-1_0.html
 */

import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as client from 'openid-client'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

// --- Paths & env -----------------------------------------------------------------------------

const root = dirname(fileURLToPath(import.meta.url))
const frontendDir = resolve(root, 'frontend')

/** Load `.env` into process.env (does not override variables already set by the shell). */
function loadDotEnv() {
  const envFile = resolve(root, '.env')
  if (!existsSync(envFile)) return
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i === -1) continue
    const k = t.slice(0, i).trim()
    let v = t.slice(i + 1).trim()
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1)
    }
    if (process.env[k] === undefined) process.env[k] = v
  }
}

loadDotEnv()

const discoveryUrl = process.env.OIDC_DISCOVERY_URL?.trim()
const issuer = process.env.OIDC_ISSUER?.trim()
const clientId = process.env.OIDC_CLIENT_ID
const clientSecret = (process.env.OIDC_CLIENT_SECRET ?? '').trim()
const redirectUri = process.env.OIDC_REDIRECT_URI ?? 'http://localhost:3000/callback'
const scope = process.env.OIDC_SCOPE ?? 'openid profile email'
const appName = process.env.OIDC_APP_NAME ?? 'OIDC client'
const port = Number(process.env.PORT ?? 3000)

if (!clientId || (!discoveryUrl && !issuer)) {
  console.error('Missing OIDC_CLIENT_ID and either OIDC_DISCOVERY_URL or OIDC_ISSUER (.env)')
  process.exit(1)
}

// --- OIDC configuration (cached after first use) ---------------------------------------------

/** @type {import('openid-client').Configuration | undefined} */
let config

/**
 * Fetches Authorization Server metadata via OIDC Discovery and builds the client config.
 * - Use OIDC_DISCOVERY_URL when the discovery document lives at a non-root path (e.g. DevClub).
 * - Confidential client: set OIDC_CLIENT_SECRET. Public + PKCE: leave secret empty.
 */
async function getConfig() {
  if (config) return config
  const serverUrl = discoveryUrl ? new URL(discoveryUrl) : new URL(issuer)
  if (clientSecret) {
    config = await client.discovery(serverUrl, clientId, undefined, client.ClientSecretPost(clientSecret))
  } else {
    config = await client.discovery(
      serverUrl,
      clientId,
      { token_endpoint_auth_method: 'none' },
      client.None(),
    )
  }
  return config
}

// --- Login session (PKCE + state); in-memory only — fine for demos, not for production scale ---

/** Maps opaque session id (cookie) → PKCE verifier + state for the token exchange. */
/** @type {Map<string, { code_verifier: string, state: string }>} */
const sessions = new Map()

function getCookie(req, name) {
  const raw = req.headers.cookie
  if (!raw) return null
  const m = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))
  return m ? decodeURIComponent(m[1]) : null
}

/** HttpOnly cookie: browser sends it back on /callback; JS cannot read it (mitigates some XSS). */
function setSessionCookie(sid) {
  return `oidc_session=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`
}

function clearSessionCookie() {
  return 'oidc_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
}

// --- HTML helpers (templates live under frontend/) -------------------------------------------

/** Escape text so it is safe inside HTML element content. */
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Simple {{KEY}} substitution (e.g. {{APP_NAME}}). Values are HTML-escaped.
 * Static pages without placeholders are sent with readFileSync only.
 */
function renderTemplate(filename, vars) {
  let html = readFileSync(resolve(frontendDir, filename), 'utf8')
  for (const [key, value] of Object.entries(vars)) {
    html = html.replaceAll(`{{${key}}}`, esc(String(value)))
  }
  return html
}

function sendHtml(res, status, html, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...extraHeaders })
  res.end(html)
}

/**
 * Display name for the welcome page: prefer UserInfo, then ID token claims.
 * (Some IdPs omit nonce in id_token; we do not send expectedNonce for that reason.)
 */
function pickName(claims, userinfo) {
  const u = userinfo && typeof userinfo === 'object' && !userinfo._error ? userinfo : null
  return (
    u?.name ??
    u?.preferred_username ??
    u?.email ??
    claims?.name ??
    claims?.preferred_username ??
    claims?.email ??
    'there'
  )
}

// --- HTTP server -----------------------------------------------------------------------------

const server = createServer(async (req, res) => {
  const host = req.headers.host ?? `localhost:${port}`
  const url = new URL(req.url ?? '/', `http://${host}`)

  try {
    // Static asset from frontend/ (only styles.css is exposed).
    if (req.method === 'GET' && url.pathname === '/static/styles.css') {
      const cssPath = resolve(frontendDir, 'styles.css')
      if (!existsSync(cssPath)) {
        res.writeHead(404)
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' })
      res.end(readFileSync(cssPath))
      return
    }

    if (req.method === 'GET' && url.pathname === '/') {
      sendHtml(res, 200, renderTemplate('index.html', { APP_NAME: appName }))
      return
    }

    if (req.method === 'GET' && url.pathname === '/auth') {
      const cfg = await getConfig()
      // PKCE: verifier stays server-side; only the challenge goes to the IdP.
      const codeVerifier = client.randomPKCECodeVerifier()
      const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier)
      // State: CSRF protection for the redirect round-trip.
      const state = client.randomState()

      const sid = randomBytes(24).toString('hex')
      sessions.set(sid, { code_verifier: codeVerifier, state })

      const redirectTo = client.buildAuthorizationUrl(cfg, {
        redirect_uri: redirectUri,
        scope,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        state,
      })
      res.writeHead(302, {
        location: redirectTo.href,
        'set-cookie': setSessionCookie(sid),
      })
      res.end()
      return
    }

    if (req.method === 'GET' && url.pathname === '/callback') {
      const sid = getCookie(req, 'oidc_session')
      const sess = sid ? sessions.get(sid) : undefined
      if (!sess) {
        sendHtml(res, 400, readFileSync(resolve(frontendDir, 'bad-session.html'), 'utf8'), {
          'set-cookie': clearSessionCookie(),
        })
        return
      }

      sessions.delete(sid)
      const cfg = await getConfig()
      const tokens = await client.authorizationCodeGrant(cfg, url, {
        pkceCodeVerifier: sess.code_verifier,
        expectedState: sess.state,
      })
      const claims = tokens.claims()

      let userinfo = null
      if (claims?.sub) {
        try {
          userinfo = await client.fetchUserInfo(cfg, tokens.access_token, claims.sub)
        } catch {
          userinfo = { _error: true }
        }
      }

      const name = pickName(claims, userinfo)
      sendHtml(
        res,
        200,
        renderTemplate('welcome.html', { USER_NAME: name, APP_NAME: appName }),
        { 'set-cookie': clearSessionCookie() },
      )
      return
    }

    sendHtml(res, 404, readFileSync(resolve(frontendDir, 'not-found.html'), 'utf8'))
  } catch (err) {
    console.error(err)
    sendHtml(res, 500, renderTemplate('error.html', { MESSAGE: String(err?.message ?? err) }), {
      'set-cookie': clearSessionCookie(),
    })
  }
})

server.listen(port, () => {
  console.log(`http://localhost:${port}`)
})
