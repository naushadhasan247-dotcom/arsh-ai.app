# GitHub OAuth and Bring-Your-Own-AI-Key update

## GitHub connection fixes
- Added the missing app-level listener for `devnova:github-token`. The OAuth popup already dispatched this event, but the main app did not subscribe to it; as a result, a successful popup authorization could leave the repository workspace without an active token.
- Validate the returned GitHub token with `GET /user` before marking the connection active.
- Added redirect-result consumption for the popup-blocked fallback and clear the fragment immediately after reading it.
- Added an optional Personal Access Token entry in Secrets Vault. The token is checked against GitHub before it is accepted. Use a fine-grained token with only the repository and Actions permissions required by your workflow.

## AI provider keys
- Expanded the quick BYOK manager to Gemini, OpenRouter, OpenAI, Anthropic Claude, DeepSeek, Mistral, Groq, and custom OpenAI-compatible endpoints.
- Added custom endpoint URL and model name fields. The existing server validates custom endpoints as public HTTPS URLs.
- Quick BYOK keys now use sessionStorage rather than persistent localStorage. Existing legacy BYOK localStorage values are migrated to the current tab session and the legacy localStorage copy is removed. For encrypted persistence across sessions, use Secrets Vault.

## Required GitHub server configuration
Set these environment variables on the DevNova server:
- `APP_URL` = the exact public app origin (for example `https://your-service.example.com`)
- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`

Set the GitHub OAuth App callback URL to:
`APP_URL + /api/auth/github/callback`

The OAuth flow still requires the user to approve access. The app does not bypass GitHub authorization or grant scopes the user has not approved.

## Verification notes
- Source-level checks and archive integrity were performed.
- A full TypeScript/Vite build could not be completed in this workspace because project dependencies (`vite` and `vite-plugin-pwa` type definitions) are not installed here. Run `npm install` and `npm run build` / `npm run lint` in the project environment before production deployment.
