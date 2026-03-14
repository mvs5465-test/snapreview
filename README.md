# octo-pane

A basic Node app for GitHub org visibility: overview metrics, open pull requests, and repo health.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Export environment variables:

   ```bash
    export GITHUB_TOKEN=your_token
    export GITHUB_ORG=your_org
    export GITHUB_MODE=ghec
    export PORT=8080
   ```

3. Start the app:

   ```bash
   npm run dev
   ```

## Secrets File

`octo-pane` will automatically load a local secrets file from:

```bash
~/.secrets/octo-pane.env
```

You can override that path with:

```bash
export OCTO_PANE_SECRETS_FILE=/some/other/path.env
```

Format:

```bash
GITHUB_MODE=ghec
GITHUB_ORG=your_org
GITHUB_TOKEN=your_shared_token
GITHUB_CLIENT_ID=your_oauth_client_id
GITHUB_CLIENT_SECRET=your_oauth_client_secret
SESSION_SECRET=your_random_secret
APP_BASE_URL=http://localhost:8080
GITHUB_OAUTH_SCOPES="repo read:org"
```

Environment variables still win over values in the file.

## Notes

- Uses GitHub REST API via Octokit.
- Caches dashboard responses in memory for 2 minutes by default.
- Repo health is based on the latest combined status for the default branch head commit.
- Includes a root `Dockerfile` and Helm chart under `chart/` to match the cluster app repo structure.

## Provider Modes

The app can run in one provider mode per deployment:

- `GHEC` mode
  - `GITHUB_MODE=ghec`
  - default API base URL: `https://api.github.com`

- `GHES` mode
  - `GITHUB_MODE=ghes`
  - requires `GITHUB_WEB_BASE_URL`
  - default API base URL becomes `${GITHUB_WEB_BASE_URL}/api/v3`

Optional override:

```bash
export GITHUB_API_BASE_URL=https://github.example.com/api/v3
```

Example GHES config:

```bash
export GITHUB_MODE=ghes
export GITHUB_WEB_BASE_URL=https://github.example.com
export GITHUB_ORG=platform
export GITHUB_TOKEN=your_ghes_token
```

## OAuth Login

If you want users to sign in as themselves, configure:

```bash
export GITHUB_CLIENT_ID=your_oauth_app_client_id
export GITHUB_CLIENT_SECRET=your_oauth_app_client_secret
export SESSION_SECRET=a_long_random_secret
export APP_BASE_URL=http://localhost:8080
export GITHUB_OAUTH_SCOPES="repo read:org"
```

When those are set together, the app switches to user-login mode:

1. users hit `/login`
2. they authorize against the configured GitHub provider
3. the app stores a server-side session
4. dashboard/API calls run with that user’s token

If those variables are not set, the app stays in shared-token mode using `GITHUB_TOKEN`.
In OAuth login mode, `GITHUB_TOKEN` is optional.

## Container

```bash
docker build -t octo-pane .
docker run --rm -p 8080:8080 \
  -e GITHUB_TOKEN="$GITHUB_TOKEN" \
  -e GITHUB_ORG="$GITHUB_ORG" \
  octo-pane
```

## Helm

Set these at deploy time:

- `image.repository`
- `image.tag`
- `env.GITHUB_MODE`
- `env.GITHUB_ORG`
- `env.GITHUB_WEB_BASE_URL` for GHES mode
- `env.GITHUB_CLIENT_ID` for OAuth login
- `env.APP_BASE_URL` for OAuth callback routing
- `secretEnv.name`

The referenced secret must contain:

- the GitHub token at `secretEnv.githubTokenKey`
- the OAuth client secret at `secretEnv.githubClientSecretKey`
- the session secret at `secretEnv.sessionSecretKey`
