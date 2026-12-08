# DevNova GitHub-to-APK integration update

This update improves the GitHub Actions build workflow and adds first-class secret categories for Agora and Cloudinary.

## Repository-to-build flow

1. Connect GitHub and select a repository/branch in Repositories.
2. Import/sync the repository into the Studio workspace. The existing Studio AI chat receives the current workspace file context when you send a request.
3. Ask the AI to add a feature. Review the staged file changes before committing them to GitHub.
4. In the APK vault, choose Build APK. DevNova dispatches the repository workflow and watches the GitHub Actions run.
5. When a build fails, the existing Auto-Healer can inspect runner logs and propose/commit fixes, then retry up to its configured limit (the current app gates the Dual-AI healer behind Pro).

## Secrets and configuration

The Secrets Vault supports Agora and Cloudinary secret categories. Mark a secret for GitHub injection, save the encrypted vault, and sync it to the connected repository. Immediately before dispatch, the existing server route enumerates repository secret *names* and injects `${{ secrets.NAME }}` references into build-step environment variables. Secret values are not committed to source files.

Suggested GitHub Actions secret names:
- `AGORA_APP_ID`
- `AGORA_APP_CERTIFICATE` (server-side only; never expose it in a mobile client)
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET` (server-side only; do not ship this in an APK)
- `FIREBASE_GOOGLE_SERVICES_JSON` or `GOOGLE_SERVICES_JSON_BASE64`
- `FIREBASE_OPTIONS_DART`
- `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`
- `ADMOB_APP_ID`, `ADMOB_BANNER_ID`, `ADMOB_INTERSTITIAL_ID`

The updated workflow supports both Flutter projects (`pubspec.yaml`) and native Gradle Android projects (`gradlew`, including common `android/gradlew` layouts). It runs tests, builds an APK, uploads the artifact, and creates a prerelease.

## Important runtime boundary

Passing an environment variable to Gradle or `--dart-define` does not automatically wire an SDK into application source code. The app must already read the corresponding build variable and initialize the relevant SDK, permissions, backend endpoints, and security rules. Firebase web config is not a substitute for Android `google-services.json`. Cloudinary API secrets and Agora certificates belong on a trusted backend, not inside an APK. Review every AI-generated change and run a real build/test before release.

## Verification

This archive update is a source/workflow patch. A successful GitHub Actions run is still required to verify a specific repository, its dependencies, SDK configuration, signing setup, and the final APK.
