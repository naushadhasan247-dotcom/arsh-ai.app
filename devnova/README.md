# DevNova AI

## Environment variables (server only)

Set these in the hosting platform's environment (Render → Environment). Never expose them as `VITE_*` variables.

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | yes | `production` |
| `APP_URL` | yes | Public URL, no trailing slash (used for the GitHub OAuth redirect) |
| `GITHUB_CLIENT_ID` | yes | GitHub OAuth App client ID |
| `GITHUB_CLIENT_SECRET` | yes | GitHub OAuth App client secret |
| `GEMINI_API_KEY` | yes | Google Gemini key (comma-separated list allowed) |
| `OPENROUTER_API_KEY` | no | OpenRouter fallback |
| `MISTRAL_API_KEY` | no | Mistral fallback |
| `OPENROUTER_MODEL` / `MISTRAL_MODEL` | no | Model overrides |
| `RAZORPAY_KEY_SECRET` | no | Razorpay payments |

The default Gemini model is `gemini-2.5-flash`. The chat, bug-doctor, build-healer and workflow-YAML endpoints try each Gemini key in order, then OpenRouter, then Mistral. Puter.js is a browser-only fallback when the backend fails; it needs no API key.

## GitHub login (1-click OAuth)

Users click **Connect GitHub**; the server handles `/api/auth/github` and `/api/auth/github/callback` (scope: `repo workflow user`). No personal access tokens are needed. In your GitHub OAuth App set the **Authorization callback URL** to `{APP_URL}/api/auth/github/callback`.

## Professional Workspace update

The **Professional Workspace** navigation entry adds a searchable feature catalog covering the developer, AI, cloud, collaboration, publishing, monitoring, marketplace, enterprise security and support capabilities shown in the product brief. Items marked **Linked module** navigate to existing workspace screens. Items marked **Integration needed** are capability entry points only; live cloud provisioning, Play Console publishing, monitoring agents, team collaboration, marketplace services and support ticketing still require their respective provider credentials and server-side integrations. This update does not replace existing Firebase, GitHub, AI, build or security modules.
