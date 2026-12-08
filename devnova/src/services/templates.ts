import { generateBuildApkYml } from './workflowTemplate';
import type { BuilderFramework, ProjectFile } from '../types/devnova';

export interface ProjectTemplate {
  id: string;
  name: string;
  framework: BuilderFramework;
  stack: string;
  description: string;
  files: Array<{ path: string; content: string; ui?: boolean }>;
  previewHtml: string;
}

const DEFAULT_YML = generateBuildApkYml({
  buildType: 'release',
  signedKeystore: true,
  autoVersionIncrement: true,
  runTests: true,
});

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'kotlin-compose',
    name: 'Kotlin Jetpack Compose',
    framework: 'android-compose',
    stack: 'Android APK & AAB · Material 3',
    description: 'Modern Android app with Gradle Kotlin DSL, Material 3 UI, and automated GitHub APK/AAB build workflow.',
    previewHtml: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#09090B;color:#F4F4F5;font-family:system-ui,sans-serif;padding:20px}.card{background:#12131A;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:16px;margin-top:16px}.btn{background:#8B5CF6;color:#fff;border:0;border-radius:10px;padding:12px 16px;width:100%;font-weight:600;margin-top:12px;cursor:pointer}</style></head><body><div style="font-size:11px;color:#06B6D4;font-weight:600;letter-spacing:.05em">DEVNOVA ANDROID</div><h1 style="margin:6px 0 4px;font-size:22px">Compose Starter</h1><p style="color:#A1A1AA;font-size:13px;margin:0">Ready to compile to APK/AAB via GitHub Actions.</p><div class="card"><div style="font-size:12px;color:#A1A1AA">Active State Counter</div><div id="cnt" style="font-size:32px;font-weight:700;margin:6px 0">0</div><button class="btn" onclick="document.getElementById('cnt').textContent = Number(document.getElementById('cnt').textContent)+1">Increment State</button></div></body></html>`,
    files: [
      {
        path: 'settings.gradle.kts',
        content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "DevNovaApp"
include(":app")
`,
      },
      {
        path: 'build.gradle.kts',
        content: `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.0" apply false
}
`,
      },
      {
        path: 'app/build.gradle.kts',
        content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.devnova.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.devnova.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        create("release") {
            val keystorePath = System.getenv("KEYSTORE_PATH")
            if (!keystorePath.isNullOrBlank()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            signingConfig = signingConfigs.getByName("release")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation(platform("androidx.compose:compose-bom:2024.09.02"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    testImplementation("junit:junit:4.13.2")
}
`,
      },
      {
        path: 'app/src/main/AndroidManifest.xml',
        content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="true"
        android:label="DevNova App"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.app.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
      },
      {
        path: 'app/src/main/java/com/devnova/app/MainActivity.kt',
        ui: true,
        content: `package com.devnova.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    HomeScreen()
                }
            }
        }
    }
}

@Composable
fun HomeScreen() {
    var count by remember { mutableIntStateOf(0) }
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text("DevNova Compose App", style = MaterialTheme.typography.headlineMedium)
        Text("Active state counter: $count", style = MaterialTheme.typography.bodyLarge)
        Button(onClick = { count++ }) {
            Text("Increment State")
        }
    }
}
`,
      },
      {
        path: '.github/workflows/build-apk.yml',
        content: DEFAULT_YML,
      },
    ],
  },
  {
    id: 'flutter-cross-platform',
    name: 'Flutter Mobile App',
    framework: 'flutter',
    stack: 'Flutter 3 · Dart · APK/AAB',
    description: 'Cross-platform Flutter starter with Material 3 widgets and pubspec configuration.',
    previewHtml: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#09090B;color:#F4F4F5;font-family:system-ui,sans-serif;padding:20px}.card{background:#12131A;border:1px solid rgba(6,182,212,.25);border-radius:16px;padding:16px;margin-top:16px}.btn{background:#06B6D4;color:#09090B;border:0;border-radius:10px;padding:12px;width:100%;font-weight:700;margin-top:12px}</style></head><body><div style="font-size:11px;color:#06B6D4;font-weight:700">FLUTTER MATERIAL 3</div><h1 style="margin:6px 0;font-size:22px">Flutter Studio App</h1><div class="card"><div style="font-size:13px;color:#A1A1AA">Cross-Platform Dart Widget Tree</div><button class="btn" onclick="this.textContent='Action Triggered'">Tap Widget</button></div></body></html>`,
    files: [
      {
        path: 'pubspec.yaml',
        content: `name: devnova_flutter_app
description: A cross-platform Flutter application built in DevNova AI.
publish_to: 'none'
version: 1.0.0+1

environment:
  sdk: '>=3.4.0 <4.0.0'

dependencies:
  flutter:
    sdk: flutter
  cupertino_icons: ^1.0.8

dev_dependencies:
  flutter_test:
    sdk: flutter
  flutter_lints: ^4.0.0

flutter:
  uses-material-design: true
`,
      },
      {
        path: 'lib/main.dart',
        ui: true,
        content: `import 'package:flutter/material.dart';

void main() {
  runApp(const DevNovaFlutterApp());
}

class DevNovaFlutterApp extends StatelessWidget {
  const DevNovaFlutterApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'DevNova Flutter',
      theme: ThemeData.dark(useMaterial3: true),
      home: const HomePage(),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  int _counter = 0;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('DevNova Flutter')),
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('Count: $_counter', style: Theme.of(context).textTheme.headlineMedium),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () => setState(() => _counter++),
              child: const Text('Increment'),
            ),
          ],
        ),
      ),
    );
  }
}
`,
      },
      {
        path: '.github/workflows/build-apk.yml',
        content: DEFAULT_YML,
      },
    ],
  },
  {
    id: 'react-web-capacitor',
    name: 'React + Web & Capacitor',
    framework: 'react-web',
    stack: 'React 19 · TypeScript · Web + APK',
    description: 'Deploy instantly as a responsive Web App or package via Capacitor into Android APK/AAB.',
    previewHtml: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#09090B;color:#F4F4F5;font-family:system-ui,sans-serif;padding:20px}.box{background:#12131A;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:16px;margin-top:16px}</style></head><body><h2 style="margin:0;font-size:20px">React + Web Studio</h2><p style="color:#A1A1AA;font-size:13px">Runs live on web & hybrid Android shell.</p><div class="box"><strong>Status:</strong> Ready for Web Hosting & APK Build</div></body></html>`,
    files: [
      {
        path: 'package.json',
        content: `{
  "name": "devnova-react-app",
  "version": "1.0.0",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  }
}
`,
      },
      {
        path: 'src/App.tsx',
        ui: true,
        content: `import { useState } from 'react';

export default function App() {
  const [tasks, setTasks] = useState<string[]>(['Configure workspace', 'Connect backend']);
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui', background: '#09090B', color: '#F4F4F5', minHeight: '100vh' }}>
      <h1>DevNova React App</h1>
      <ul>
        {tasks.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
      <button onClick={() => setTasks([...tasks, 'Task #' + (tasks.length + 1)])}>Add Task</button>
    </main>
  );
}
`,
      },
      {
        path: '.github/workflows/build-apk.yml',
        content: DEFAULT_YML,
      },
    ],
  },
  {
    id: 'html5-web-app',
    name: 'HTML5 Instant Web App',
    framework: 'html5',
    stack: 'HTML5 · CSS · Vanilla JS',
    description: 'Zero-build single-page HTML5 web app with instant live preview and GitHub Pages deployment.',
    previewHtml: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#09090B;color:#F4F4F5;font-family:system-ui,sans-serif;padding:20px}.card{background:#12131A;border:1px solid rgba(16,185,129,.3);border-radius:14px;padding:16px;margin-top:14px}</style></head><body><h2 style="margin:0">HTML5 App</h2><div class="card">Lightweight interactive web application.</div></body></html>`,
    files: [
      {
        path: 'index.html',
        ui: true,
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DevNova HTML5 App</title>
</head>
<body style="background:#09090B;color:#F4F4F5;font-family:system-ui;padding:24px;">
  <h1>DevNova HTML5 Project</h1>
  <p>Edit this file to preview live or deploy directly to GitHub Pages.</p>
</body>
</html>
`,
      },
    ],
  },
];

export function templateToProjectFiles(tpl: ProjectTemplate): ProjectFile[] {
  return tpl.files.map((f) => ({
    path: f.path,
    content: f.content,
    originalContent: f.content,
    sha: null,
    action: 'create',
    ui: f.ui,
    previewHtml: f.ui ? tpl.previewHtml : undefined,
  }));
}
