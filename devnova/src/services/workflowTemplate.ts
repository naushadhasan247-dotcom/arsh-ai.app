import type { WorkflowVisualConfig } from '../types/devnova';

export function generateBuildApkYml(cfg: WorkflowVisualConfig): string {
  const defaultBuildType = cfg.buildType === 'debug' ? 'debug' : 'release';
  const signedDefault = cfg.signedKeystore ? 'true' : 'false';
  const versionDefault = cfg.autoVersionIncrement ? 'true' : 'false';
  const testsDefault = cfg.runTests ? 'true' : 'false';

  return `name: DevNova Android APK Build

on:
  workflow_dispatch:
    inputs:
      build_type:
        description: 'Build variant (debug or release)'
        required: true
        default: '${defaultBuildType}'
        type: choice
        options:
          - debug
          - release
      signed_keystore:
        description: 'Sign APK with GitHub Secret Keystore'
        required: true
        default: ${signedDefault}
        type: boolean
      auto_version_increment:
        description: 'Auto-increment versionCode before build'
        required: true
        default: ${versionDefault}
        type: boolean
      run_tests:
        description: 'Run unit tests before assembling APK'
        required: true
        default: ${testsDefault}
        type: boolean
  push:
    branches:
      - main

permissions:
  contents: write
  actions: read

jobs:
  build-android:
    name: Assemble & Sign Android APK
    runs-on: ubuntu-latest
    timeout-minutes: 25

    steps:
      - name: Checkout Repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'
          cache: 'gradle'

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Grant Gradle Wrapper Execute Permission
        run: |
          if [ -f "./gradlew" ]; then
            chmod +x ./gradlew
          fi

      - name: Auto-Increment Version Code & Name
        if: \${{ inputs.auto_version_increment == true }}
        run: |
          GRADLE_FILE=""
          if [ -f "app/build.gradle.kts" ]; then GRADLE_FILE="app/build.gradle.kts"; fi
          if [ -f "app/build.gradle" ]; then GRADLE_FILE="app/build.gradle"; fi
          if [ -n "$GRADLE_FILE" ]; then
            CURRENT_CODE=$(grep -E "versionCode\\s*=?\\s*[0-9]+" "$GRADLE_FILE" | head -n1 | grep -oE "[0-9]+")
            if [ -n "$CURRENT_CODE" ]; then
              NEXT_CODE=$((CURRENT_CODE + 1))
              sed -i -E "s/(versionCode\\s*=?\\s*)[0-9]+/\\1$NEXT_CODE/" "$GRADLE_FILE"
              echo "VERSION_CODE=$NEXT_CODE" >> "$GITHUB_ENV"
            fi
          fi
          if [ -f "pubspec.yaml" ]; then
            PUB_VER=$(grep -E "^version:" pubspec.yaml | head -n1 | sed -E 's/version:[[:space:]]*//')
            BASE_VER=$(echo "$PUB_VER" | cut -d'+' -f1)
            BUILD_NUM=$(echo "$PUB_VER" | cut -s -d'+' -f2)
            if [ -n "$BASE_VER" ]; then
              NEXT_BUILD=$(( \${BUILD_NUM:-1} + 1 ))
              sed -i -E "s/^version:.*/version: \${BASE_VER}+\${NEXT_BUILD}/" pubspec.yaml
            fi
          fi

      - name: Decode Signing Keystore
        if: \${{ inputs.signed_keystore == true || '${signedDefault}' == 'true' }}
        env:
          KEYSTORE_BASE64: \${{ secrets.KEYSTORE_BASE64 }}
        run: |
          if [ -n "$KEYSTORE_BASE64" ]; then
            echo "$KEYSTORE_BASE64" | base64 -d > app/release-keystore.jks
            echo "KEYSTORE_PATH=$(pwd)/app/release-keystore.jks" >> "$GITHUB_ENV"
          fi

      - name: Run Unit Tests
        if: \${{ inputs.run_tests == true || '${testsDefault}' == 'true' }}
        run: |
          if [ -f "./gradlew" ]; then
            ./gradlew testDebugUnitTest --stacktrace
          fi

      - name: Build Android APK
        env:
          KEYSTORE_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
        run: |
          VARIANT="\${{ inputs.build_type || '${defaultBuildType}' }}"
          TASK="assembleRelease"
          if [ "$VARIANT" = "debug" ]; then
            TASK="assembleDebug"
          fi
          if [ -f "./gradlew" ]; then
            ./gradlew $TASK --no-daemon --stacktrace
          fi

      - name: Locate Built APK
        id: find_apk
        run: |
          APK_PATH=$(find app/build/outputs/apk -name "*.apk" | head -n 1)
          if [ -z "$APK_PATH" ]; then
            echo "No APK produced" >&2
            exit 1
          fi
          echo "apk_path=$APK_PATH" >> "$GITHUB_OUTPUT"

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: devnova-android-apk
          path: \${{ steps.find_apk.outputs.apk_path }}
          retention-days: 30

      - name: Create GitHub Release with APK
        if: \${{ success() }}
        uses: softprops/action-gh-release@v2
        with:
          tag_name: v1.0.\${{ github.run_number }}
          name: Build #\${{ github.run_number }} (\${{ inputs.build_type || '${defaultBuildType}' }})
          files: \${{ steps.find_apk.outputs.apk_path }}

      - name: Cleanup Sensitive Keystore
        if: always()
        run: rm -f app/release-keystore.jks

      - name: Send Build Alert Webhook
        if: \${{ always() && secrets.TELEGRAM_WEBHOOK_URL != '' }}
        env:
          TELEGRAM_WEBHOOK_URL: \${{ secrets.TELEGRAM_WEBHOOK_URL }}
        run: |
          curl -s -X POST "$TELEGRAM_WEBHOOK_URL" \\
            -H "Content-Type: application/json" \\
            -d "{\\"text\\": \\"DevNova Build #\${{ github.run_number }} (\${{ github.repository }}): \${{ job.status }}\\"}" || true
`;
}

export function parseWorkflowVisualConfig(yaml: string): WorkflowVisualConfig {
  const buildMatch = yaml.match(/build_type:[\s\S]*?default:\s*['"]?(debug|release)['"]?/i);
  const signedMatch = yaml.match(/signed_keystore:[\s\S]*?default:\s*(true|false)/i);
  const verMatch = yaml.match(/auto_version_increment:[\s\S]*?default:\s*(true|false)/i);
  const testMatch = yaml.match(/run_tests:[\s\S]*?default:\s*(true|false)/i);

  return {
    buildType: buildMatch?.[1]?.toLowerCase() === 'debug' ? 'debug' : 'release',
    signedKeystore: signedMatch ? signedMatch[1].toLowerCase() === 'true' : true,
    autoVersionIncrement: verMatch ? verMatch[1].toLowerCase() === 'true' : true,
    runTests: testMatch ? testMatch[1].toLowerCase() === 'true' : true,
  };
}
