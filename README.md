# IITD OAuth — sample OIDC client

OAuth 2.0 **authorization code** flow with mandatory **PKCE (S256)**. Register your app in the developer portal, then run this sample Node client against the OpenID Provider.

## OpenID Connect discovery

Use the discovery document for endpoints, scopes, and supported features. Set **`OIDC_DISCOVERY_URL`** to this URL in your `.env`:

```bash
OIDC_DISCOVERY_URL=https://auth.devclub.in/api/oauth/.well-known/openid-configuration
```

Full source code is maintained in **[3x3cu73/oidc-client](https://github.com/3x3cu73/oidc-client)**. Below are the key pieces for quick integration.

## Environment variables

The sample loads a `.env` file next to `server.mjs` if present (only sets variables that are **not** already defined in the process environment).

| Variable | Required | Description |
|----------|----------|-------------|
| `OIDC_CLIENT_ID` | Yes | Client ID from the developer portal. |
| `OIDC_CLIENT_SECRET` | Yes* | Client secret from the portal. With a secret set, the sample uses **client_secret_post** at the token endpoint. |
| `OIDC_REDIRECT_URI` | Yes | Redirect URI; must **exactly** match a URI registered for this client (e.g. `http://localhost:3000/callback`). |
| `OIDC_SCOPE` | Yes | Space-separated OAuth scopes (e.g. `openid profile email`). |
| `OIDC_DISCOVERY_URL` | One of | Full URL to the OpenID configuration JSON (**recommended**). Example: `https://auth.devclub.in/api/oauth/.well-known/openid-configuration` |
| `OIDC_ISSUER` | One of | Issuer base URL, if you are **not** using `OIDC_DISCOVERY_URL`. |
| `OIDC_APP_NAME` | No | Label on the sign-in page. Default: `OIDC client`. |
| `PORT` | No | HTTP listen port. Default: `3000`. |

\* **Public client (PKCE only):** If the portal registers a client **without** a secret, leave `OIDC_CLIENT_SECRET` empty; the sample uses `token_endpoint_auth_method: none` in that case.

**Required overall:** `OIDC_CLIENT_ID`, `OIDC_REDIRECT_URI`, `OIDC_SCOPE`, and either `OIDC_DISCOVERY_URL` or `OIDC_ISSUER`. For confidential clients, also set `OIDC_CLIENT_SECRET`.

## Prerequisites

- **Node.js 18+** (20 LTS recommended)
- An OAuth client registered with a redirect URI that **exactly** matches `OIDC_REDIRECT_URI` in your `.env`

## Run the sample app

The sample lives in **[3x3cu73/oidc-client](https://github.com/3x3cu73/oidc-client)**.

1. Get the latest code from GitHub (first time: clone; later: pull).
2. Create your env file: `cp .env.example .env`, then edit `.env` with all required values (see table above).
3. Install dependencies: `npm install`.
4. Start the server: `npm start` (runs `node server.mjs`). The process prints a URL such as `http://localhost:3000` unless you set `PORT`.
5. In your browser, open that URL, click **Sign in**, complete login at the provider; you should land on `/callback` and see the welcome page.

### First-time setup

```bash
git clone https://github.com/3x3cu73/oidc-client
cd oidc-client
```

### Updates

```bash
git pull
```

### Configure and run

```bash
cp .env.example .env
# Edit .env: OIDC_CLIENT_ID, OIDC_CLIENT_SECRET (if applicable), OIDC_REDIRECT_URI,
# OIDC_SCOPE, OIDC_DISCOVERY_URL (or OIDC_ISSUER)

npm install
npm start
```

Then open **http://localhost:3000** in a browser (or `http://localhost:${PORT}` if `PORT` is set).

## Project layout

| Path | Role |
|------|------|
| `server.mjs` | HTTP server, OIDC/PKCE, template rendering |
| `frontend/` | HTML + CSS (placeholders like `{{APP_NAME}}` filled by the server) |
| `.env` | Local secrets (not committed; use `.env.example` as a template) |
