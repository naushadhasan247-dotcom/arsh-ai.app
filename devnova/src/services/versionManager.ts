import type { ProjectFile } from '../types/devnova';

export interface ProjectVersionInfo {
  versionName: string;
  versionCode: number;
  targetFile: string | null;
}

export function extractProjectAppVersion(
  files: ProjectFile[],
  fallbackName = '1.0.0',
  fallbackCode = 1
): ProjectVersionInfo {
  const gradleFile = files.find((f) =>
    /^(app\/)?build\.gradle(\.kts)?$/i.test(f.path) &&
    (/versionCode/i.test(f.content) || /versionName/i.test(f.content))
  );
  if (gradleFile) {
    const codeMatch = gradleFile.content.match(/versionCode\s*=?\s*(\d+)/);
    const nameMatch = gradleFile.content.match(/versionName\s*=?\s*["']([^"']+)["']/);
    return {
      versionCode: codeMatch ? Math.max(1, parseInt(codeMatch[1], 10)) : fallbackCode,
      versionName: nameMatch ? nameMatch[1].trim() : fallbackName,
      targetFile: gradleFile.path,
    };
  }

  const pubspecFile = files.find((f) => /^pubspec\.yaml$/i.test(f.path));
  if (pubspecFile) {
    const verMatch = pubspecFile.content.match(/^version:\s*([^\s+#]+)(?:\+(\d+))?/m);
    if (verMatch) {
      return {
        versionName: verMatch[1].trim() || fallbackName,
        versionCode: verMatch[2] ? Math.max(1, parseInt(verMatch[2], 10)) : fallbackCode,
        targetFile: pubspecFile.path,
      };
    }
  }

  const pkgFile = files.find((f) => /^package\.json$/i.test(f.path));
  if (pkgFile) {
    const verMatch = pkgFile.content.match(/"version"\s*:\s*"([^"]+)"/);
    if (verMatch) {
      return {
        versionName: verMatch[1].trim() || fallbackName,
        versionCode: fallbackCode,
        targetFile: pkgFile.path,
      };
    }
  }

  return {
    versionName: fallbackName,
    versionCode: fallbackCode,
    targetFile: null,
  };
}

export function bumpVersionNamePatch(versionName: string): string {
  const trimmed = (versionName || '1.0.0').trim();
  const semver = trimmed.match(/^(\d+)\.(\d+)\.(\d+)(.*)$/);
  if (semver) {
    const nextPatch = parseInt(semver[3], 10) + 1;
    return `${semver[1]}.${semver[2]}.${nextPatch}${semver[4] || ''}`;
  }
  const twoPart = trimmed.match(/^(\d+)\.(\d+)$/);
  if (twoPart) {
    return `${twoPart[1]}.${twoPart[2]}.1`;
  }
  const trailingNum = trimmed.match(/^(.*?)(\d+)$/);
  if (trailingNum) {
    return `${trailingNum[1]}${parseInt(trailingNum[2], 10) + 1}`;
  }
  return `${trimmed}.1`;
}

export function applyProjectAppVersion(
  files: ProjectFile[],
  versionName: string,
  versionCode: number
): { files: ProjectFile[]; updatedPaths: string[] } {
  const cleanName = (versionName || '1.0.0').replace(/["'\r\n]/g, '').trim() || '1.0.0';
  const cleanCode = Math.max(1, Math.floor(Number(versionCode) || 1));
  const updatedPaths: string[] = [];

  const nextFiles = files.map((file) => {
    if (/^(app\/)?build\.gradle(\.kts)?$/i.test(file.path)) {
      let nextContent = file.content;
      const isKts = /\.kts$/i.test(file.path);

      if (/versionCode\s*=?\s*\d+/.test(nextContent)) {
        nextContent = nextContent.replace(
          /(versionCode\s*=?\s*)\d+/g,
          `$1${cleanCode}`
        );
      } else if (/defaultConfig\s*\{/.test(nextContent)) {
        const line = isKts ? `        versionCode = ${cleanCode}\n` : `        versionCode ${cleanCode}\n`;
        nextContent = nextContent.replace(/defaultConfig\s*\{\s*\n/, (m) => `${m}${line}`);
      }

      if (/versionName\s*=?\s*["'][^"']*["']/.test(nextContent)) {
        nextContent = nextContent.replace(
          /(versionName\s*=?\s*["'])[^"']*(["'])/g,
          `$1${cleanName}$2`
        );
      } else if (/defaultConfig\s*\{/.test(nextContent)) {
        const line = isKts
          ? `        versionName = "${cleanName}"\n`
          : `        versionName "${cleanName}"\n`;
        nextContent = nextContent.replace(/defaultConfig\s*\{\s*\n/, (m) => `${m}${line}`);
      }

      if (nextContent !== file.content) {
        updatedPaths.push(file.path);
        return {
          ...file,
          content: nextContent,
          action: file.sha ? 'update' : file.action,
        };
      }
      return file;
    }

    if (/^pubspec\.yaml$/i.test(file.path)) {
      let nextContent = file.content;
      if (/^version:\s*.+$/m.test(nextContent)) {
        nextContent = nextContent.replace(
          /^version:\s*.+$/m,
          `version: ${cleanName}+${cleanCode}`
        );
      } else {
        nextContent = `${nextContent.trimEnd()}\nversion: ${cleanName}+${cleanCode}\n`;
      }
      if (nextContent !== file.content) {
        updatedPaths.push(file.path);
        return {
          ...file,
          content: nextContent,
          action: file.sha ? 'update' : file.action,
        };
      }
      return file;
    }

    if (/^package\.json$/i.test(file.path)) {
      let nextContent = file.content;
      if (/"version"\s*:\s*"[^"]*"/.test(nextContent)) {
        nextContent = nextContent.replace(
          /("version"\s*:\s*")[^"]*(")/,
          `$1${cleanName}$2`
        );
      }
      if (nextContent !== file.content) {
        updatedPaths.push(file.path);
        return {
          ...file,
          content: nextContent,
          action: file.sha ? 'update' : file.action,
        };
      }
      return file;
    }

    return file;
  });

  return { files: nextFiles, updatedPaths };
}
