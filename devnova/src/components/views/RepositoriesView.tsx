import { useEffect, useMemo, useRef, useState } from 'react';
import { ConnectGitHubButton } from '../common/ConnectGitHubButton';
import JSZip from 'jszip';
import {
  GitBranch,
  Star,
  GitFork,
  Eye,
  Plus,
  GitPullRequest,
  CircleDot,
  Sparkles,
  RefreshCw,
  ExternalLink,
  Check,
  Loader2,
  Shield,
  Users,
  Trash2,
  Folder,
  FolderOpen,
  FileCode2,
  FilePlus,
  FolderPlus,
  Upload,
  FileArchive,
  Pencil,
  Save,
  ChevronRight,
  ChevronDown,
  X,
} from 'lucide-react';
import {
  applyBranchProtection,
  commitMultipleFiles,
  createBranch,
  createIssue,
  createPullRequest,
  createRepository,
  deleteRepoFile,
  deleteRepository,
  forkRepo,
  getRepoInfo,
  listBranches,
  listIssues,
  listPullRequests,
  listUserRepos,
  mergePullRequest,
  readRepoFile,
  renameRepoFile,
  scanRepoTree,
  toggleStarRepo,
  updateRepoVisibility,
  upsertRepoFile,
  watchRepo,
} from '../../services/githubApi';
import type {
  GitHubAccountProfile,
  GitHubGovernanceSettings,
  ProjectFile,
  RepoConnection,
} from '../../types/devnova';

interface RepositoriesViewProps {
  connection: RepoConnection;
  githubToken: string;
  githubAccounts: GitHubAccountProfile[];
  onAddGithubAccount: (profile: GitHubAccountProfile) => void;
  onSwitchGithubAccount: (profile: GitHubAccountProfile) => void;
  governance: GitHubGovernanceSettings;
  onUpdateGovernance: (next: GitHubGovernanceSettings) => void;
  onSelectRepo: (conn: RepoConnection) => void;
  onAiIssueToCode: (issueNumber: number, title: string, body: string) => void;
  files: ProjectFile[];
  onSyncFilesToWorkspace: (
    updates: Array<{ path: string; content: string; sha?: string | null; isBase64?: boolean }>
  ) => void;
  onRemoveFileFromWorkspace: (path: string) => void;
  onRenameFileInWorkspace: (
    oldPath: string,
    newPath: string,
    content: string,
    sha?: string | null
  ) => void;
  onRepoVisibilityUpdated?: (isPrivate: boolean) => void;
}

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: TreeNode[];
}

function buildHierarchy(paths: string[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const fullPath of [...paths].sort()) {
    const parts = fullPath.split('/').filter(Boolean);
    let current = root;
    let accum = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      accum = accum ? `${accum}/${part}` : part;
      const isDir = i < parts.length - 1;
      let existing = current.find((n) => n.name === part && n.isDir === isDir);
      if (!existing) {
        existing = { name: part, path: accum, isDir, children: [] };
        current.push(existing);
      }
      current = existing.children;
    }
  }
  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    nodes.forEach((n) => sortNodes(n.children));
  };
  sortNodes(root);
  return root;
}

const BINARY_ASSET_RE = /\.(png|jpe?g|webp|gif|ico|ttf|otf|woff2?|apk|aab|jar|zip|jks|keystore)$/i;

export function RepositoriesView({
  connection,
  githubToken,
  githubAccounts,
  onAddGithubAccount,
  onSwitchGithubAccount,
  governance,
  onUpdateGovernance,
  onSelectRepo,
  onAiIssueToCode,
  files,
  onSyncFilesToWorkspace,
  onRemoveFileFromWorkspace,
  onRenameFileInWorkspace,
  onRepoVisibilityUpdated,
}: RepositoriesViewProps) {
  const [subTab, setSubTab] = useState<
    'files' | 'overview' | 'branches' | 'issues' | 'prs' | 'governance'
  >('files');
  const [ownerInput, setOwnerInput] = useState(connection.owner);
  const [repoInput, setRepoInput] = useState(connection.repo);
  const [branchInput, setBranchInput] = useState(connection.branch || 'main');

  const [myRepos, setMyRepos] = useState<
    Array<{
      id: number;
      full_name: string;
      name: string;
      private: boolean;
      default_branch: string;
      stargazers_count: number;
      forks_count: number;
      owner: { login: string };
    }>
  >([]);
  const [repoMeta, setRepoMeta] = useState<{
    full_name: string;
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    subscribers_count: number;
    html_url: string;
    private: boolean;
  } | null>(null);

  const [repoPaths, setRepoPaths] = useState<string[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    app: true,
    src: true,
    lib: true,
    '.github': true,
    '.github/workflows': true,
  });
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState<string>('');
  const [editorSha, setEditorSha] = useState<string | null>(null);
  const [editorIsBase64, setEditorIsBase64] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [fileLoading, setFileLoading] = useState(false);

  // Create File / Create Folder / Rename / Quick Create Repo modals
  const [createRepoModalOpen, setCreateRepoModalOpen] = useState(false);
  const [createFileOpen, setCreateFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [newFileContent, setNewFileContent] = useState('');
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [newFolderPath, setNewFolderPath] = useState('');
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const [branches, setBranches] = useState<Array<{ name: string; protected: boolean }>>([]);
  const [issues, setIssues] = useState<
    Array<{ number: number; title: string; body: string | null; state: string; html_url: string; user: { login: string } }>
  >([]);
  const [prs, setPrs] = useState<
    Array<{
      number: number;
      title: string;
      state: string;
      html_url: string;
      head: { ref: string };
      base: { ref: string };
      user: { login: string };
    }>
  >([]);

  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(governance.defaultRepoPrivate);
  const [confirmMakePublicOpen, setConfirmMakePublicOpen] = useState(false);

  const [newBranchName, setNewBranchName] = useState('');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueBody, setIssueBody] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [prHead, setPrHead] = useState('');
  const [prBase, setPrBase] = useState(connection.branch || 'main');
  const [prBody, setPrBody] = useState('');

  // Multi-account add state

  // Strict repo delete confirmation
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const uploadFilesInputRef = useRef<HTMLInputElement>(null);
  const uploadFolderInputRef = useRef<HTMLInputElement>(null);
  const uploadZipInputRef = useRef<HTMLInputElement>(null);

  const runAction = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GitHub operation failed.');
    } finally {
      setLoading(false);
    }
  };

  const refreshActiveRepo = async () => {
    if (!githubToken.trim()) return;
    await runAction(async () => {
      const repos = await listUserRepos(githubToken);
      setMyRepos(repos);
      if (connection.owner && connection.repo) {
        const [meta, br, iss, pull, treePaths] = await Promise.all([
          getRepoInfo(connection, githubToken),
          listBranches(connection, githubToken).catch(() => []),
          listIssues(connection, githubToken).catch(() => []),
          listPullRequests(connection, githubToken).catch(() => []),
          scanRepoTree(connection, githubToken).catch(() => []),
        ]);
      setRepoMeta(meta);
        onRepoVisibilityUpdated?.(meta.private);
        setBranches(br);
        setIssues(iss);
        setPrs(pull);
        setRepoPaths(treePaths);
      }
    });
  };

  useEffect(() => {
    setNewRepoPrivate(governance.defaultRepoPrivate);
  }, [governance.defaultRepoPrivate]);

  useEffect(() => {
    setOwnerInput(connection.owner);
    setRepoInput(connection.repo);
    setBranchInput(connection.branch || 'main');
    if (githubToken.trim()) {
      refreshActiveRepo().catch(() => {});
    }
  }, [connection.owner, connection.repo, connection.branch, githubToken]);

  const combinedPaths = useMemo(() => {
    const set = new Set<string>(repoPaths);
    files.forEach((f) => set.add(f.path));
    return Array.from(set);
  }, [repoPaths, files]);

  const fileTree = useMemo(() => buildHierarchy(combinedPaths), [combinedPaths]);

  const openFileInEditor = async (path: string) => {
    setErrorMsg(null);
    setSelectedFilePath(path);
    setEditorDirty(false);
    setCommitMessage(`Update ${path}`);
    const isBinary = BINARY_ASSET_RE.test(path);
    setEditorIsBase64(isBinary);

    const localMatch = files.find((f) => f.path === path);
    if (localMatch && (localMatch.content !== localMatch.originalContent || !githubToken.trim() || !connection.owner)) {
      setEditorContent(localMatch.content);
      setEditorSha(localMatch.sha);
      return;
    }

    if (githubToken.trim() && connection.owner && connection.repo && repoPaths.includes(path)) {
      if (isBinary) {
        setEditorContent(localMatch?.content || '(Binary asset stored in repository)');
        setEditorSha(localMatch?.sha || null);
        return;
      }
      setFileLoading(true);
      try {
        const fetched = await readRepoFile(connection, githubToken, path);
        setEditorContent(fetched.content);
        setEditorSha(fetched.sha);
      } catch (err) {
        if (localMatch) {
          setEditorContent(localMatch.content);
          setEditorSha(localMatch.sha);
        } else {
          setErrorMsg(err instanceof Error ? err.message : `Failed to load ${path}`);
        }
      } finally {
        setFileLoading(false);
      }
    } else if (localMatch) {
      setEditorContent(localMatch.content);
      setEditorSha(localMatch.sha);
    }
  };

  const handleCommitSaveFile = async () => {
    if (!selectedFilePath) return;
    await runAction(async () => {
      const msg = commitMessage.trim() || `Update ${selectedFilePath}`;
      let nextSha = editorSha;
      if (githubToken.trim() && connection.owner && connection.repo) {
        const res = await upsertRepoFile(
          connection,
          githubToken,
          selectedFilePath,
          editorContent,
          msg,
          editorSha,
          editorIsBase64
        );
        nextSha = res.sha;
        setEditorSha(res.sha);
        if (!repoPaths.includes(selectedFilePath)) {
          setRepoPaths((prev) => [...prev, selectedFilePath]);
        }
      }
      onSyncFilesToWorkspace([
        {
          path: selectedFilePath,
          content: editorContent,
          sha: nextSha,
          isBase64: editorIsBase64,
        },
      ]);
      setEditorDirty(false);
      setStatusMsg(
        githubToken.trim() && connection.owner && connection.repo
          ? `Committed "${selectedFilePath}" to ${connection.owner}/${connection.repo} (${connection.branch}).`
          : `Saved "${selectedFilePath}" to local workspace.`
      );
    });
  };

  const handleCreateFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFilePath.trim().replace(/^\/+/, '');
    if (!clean) return;
    await runAction(async () => {
      let nextSha: string | null = null;
      if (githubToken.trim() && connection.owner && connection.repo) {
        const res = await upsertRepoFile(
          connection,
          githubToken,
          clean,
          newFileContent,
          `Create ${clean}`,
          null,
          false
        );
        nextSha = res.sha;
        setRepoPaths((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      }
      onSyncFilesToWorkspace([{ path: clean, content: newFileContent, sha: nextSha }]);
      setSelectedFilePath(clean);
      setEditorContent(newFileContent);
      setEditorSha(nextSha);
      setEditorIsBase64(false);
      setEditorDirty(false);
      setCreateFileOpen(false);
      setNewFilePath('');
      setNewFileContent('');
      setStatusMsg(`Created file "${clean}".`);
    });
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const folder = newFolderPath.trim().replace(/^\/+|\/+$/g, '');
    if (!folder) return;
    const gitkeepPath = `${folder}/.gitkeep`;
    await runAction(async () => {
      let nextSha: string | null = null;
      if (githubToken.trim() && connection.owner && connection.repo) {
        const res = await upsertRepoFile(
          connection,
          githubToken,
          gitkeepPath,
          '',
          `Create folder ${folder}`,
          null,
          false
        );
        nextSha = res.sha;
        setRepoPaths((prev) => (prev.includes(gitkeepPath) ? prev : [...prev, gitkeepPath]));
      }
      onSyncFilesToWorkspace([{ path: gitkeepPath, content: '', sha: nextSha }]);
      setExpandedDirs((prev) => ({ ...prev, [folder]: true }));
      setCreateFolderOpen(false);
      setNewFolderPath('');
      setStatusMsg(`Created folder "${folder}/".`);
    });
  };

  const handleDeleteTargetFile = async (path: string) => {
    await runAction(async () => {
      if (githubToken.trim() && connection.owner && connection.repo && repoPaths.includes(path)) {
        await deleteRepoFile(
          connection,
          githubToken,
          path,
          `Delete ${path}`,
          path === selectedFilePath ? editorSha : null
        );
        setRepoPaths((prev) => prev.filter((p) => p !== path));
      }
      onRemoveFileFromWorkspace(path);
      if (selectedFilePath === path) {
        setSelectedFilePath(null);
        setEditorContent('');
        setEditorSha(null);
        setEditorDirty(false);
      }
      setStatusMsg(`Deleted "${path}".`);
    });
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const targetNew = renameValue.trim().replace(/^\/+/, '');
    if (!targetNew || targetNew === renameTarget) {
      setRenameTarget(null);
      return;
    }
    await runAction(async () => {
      let contentToMove = renameTarget === selectedFilePath ? editorContent : '';
      let shaToMove = renameTarget === selectedFilePath ? editorSha : null;
      const isBin = BINARY_ASSET_RE.test(renameTarget);

      if (!contentToMove) {
        const local = files.find((f) => f.path === renameTarget);
        if (local) {
          contentToMove = local.content;
          shaToMove = local.sha;
        } else if (githubToken.trim() && connection.owner && connection.repo && !isBin) {
          const fetched = await readRepoFile(connection, githubToken, renameTarget);
          contentToMove = fetched.content;
          shaToMove = fetched.sha;
        }
      }

      let nextSha = shaToMove;
      if (githubToken.trim() && connection.owner && connection.repo && repoPaths.includes(renameTarget)) {
        const res = await renameRepoFile(
          connection,
          githubToken,
          renameTarget,
          targetNew,
          contentToMove,
          shaToMove,
          isBin
        );
        nextSha = res.sha;
        setRepoPaths((prev) => [...prev.filter((p) => p !== renameTarget), targetNew]);
      }

      onRenameFileInWorkspace(renameTarget, targetNew, contentToMove, nextSha);
      if (selectedFilePath === renameTarget) {
        setSelectedFilePath(targetNew);
        setEditorSha(nextSha);
      }
      setRenameTarget(null);
      setRenameValue('');
      setStatusMsg(`Renamed "${renameTarget}" → "${targetNew}".`);
    });
  };

  const pushUploadedBatch = async (
    batch: Array<{ path: string; content: string; isBase64: boolean }>,
    sourceLabel: string
  ) => {
    if (batch.length === 0) return;
    await runAction(async () => {
      if (githubToken.trim() && connection.owner && connection.repo) {
        await commitMultipleFiles(
          connection,
          githubToken,
          batch.map((b) => ({ path: b.path, content: b.content, isBase64: b.isBase64 })),
          `Upload ${batch.length} file(s) from ${sourceLabel}`
        );
        setRepoPaths((prev) => {
          const set = new Set(prev);
          batch.forEach((b) => set.add(b.path));
          return Array.from(set);
        });
      }
      onSyncFilesToWorkspace(
        batch.map((b) => ({
          path: b.path,
          content: b.content,
          sha: null,
          isBase64: b.isBase64,
        }))
      );
      setStatusMsg(`Uploaded & synced ${batch.length} file(s) from ${sourceLabel}.`);
    });
  };

  const handleUploadFilesOrFolder = async (e: React.ChangeEvent<HTMLInputElement>, isFolder: boolean) => {
    const selected = Array.from(e.target.files || []).slice(0, 60);
    if (selected.length === 0) return;
    const batch: Array<{ path: string; content: string; isBase64: boolean }> = [];

    for (const file of selected) {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const cleanPath = rel.replace(/^\/+/, '');
      if (/(^|\/)(\.git|node_modules|build)\//i.test(cleanPath)) continue;
      const isBin = BINARY_ASSET_RE.test(cleanPath);
      if (isBin) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(file);
        });
        batch.push({ path: cleanPath, content: dataUrl.split(',')[1] || '', isBase64: true });
      } else {
        const text = await file.text();
        batch.push({ path: cleanPath, content: text, isBase64: false });
      }
    }
    e.target.value = '';
    await pushUploadedBatch(batch, isFolder ? 'Folder' : 'Files');
  };

  const handleUploadZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const zip = await JSZip.loadAsync(file);
    const batch: Array<{ path: string; content: string; isBase64: boolean }> = [];
    const entries = Object.entries(zip.files).filter(([, entry]) => !entry.dir);

    // Strip single common root wrapper directory if present
    const firstParts = entries.map(([p]) => p.split('/')[0]);
    const commonRoot =
      firstParts.length > 1 && firstParts.every((p) => p === firstParts[0]) ? `${firstParts[0]}/` : '';

    for (const [rawPath, entry] of entries.slice(0, 60)) {
      const cleanPath = (commonRoot && rawPath.startsWith(commonRoot)
        ? rawPath.slice(commonRoot.length)
        : rawPath
      ).replace(/^\/+/, '');
      if (!cleanPath || /(^|\/)(\.git|node_modules|build)\//i.test(cleanPath)) continue;
      const isBin = BINARY_ASSET_RE.test(cleanPath);
      if (isBin) {
        const b64 = await entry.async('base64');
        batch.push({ path: cleanPath, content: b64, isBase64: true });
      } else {
        const text = await entry.async('string');
        batch.push({ path: cleanPath, content: text, isBase64: false });
      }
    }
    await pushUploadedBatch(batch, file.name);
  };

  const handleCreateRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName.trim()) return;
    await runAction(async () => {
      const created = await createRepository(
        githubToken,
        newRepoName.trim(),
        newRepoDesc.trim(),
        newRepoPrivate
      );
      setStatusMsg(`Created ${created.full_name} (${newRepoPrivate ? 'Private' : 'Public'}).`);
      setNewRepoName('');
      setNewRepoDesc('');
      setCreateRepoModalOpen(false);
      onSelectRepo({
        owner: created.owner.login,
        repo: created.name,
        branch: created.default_branch || 'main',
      });
    });
  };

  const toggleGov = async (key: keyof GitHubGovernanceSettings) => {
    const nextGov = { ...governance, [key]: !governance[key] };
    onUpdateGovernance(nextGov);

    if (
      ['mainBranchProtected', 'forcePushDisabled', 'branchDeleteRestricted', 'prReviewRequired'].includes(key) &&
      connection.owner &&
      connection.repo &&
      githubToken.trim()
    ) {
      if (nextGov.mainBranchProtected) {
        await runAction(async () => {
          await applyBranchProtection(
            connection,
            githubToken,
            connection.branch || 'main',
            {
              requirePrReviews: nextGov.prReviewRequired,
              allowForcePush: !nextGov.forcePushDisabled,
              allowDeletions: !nextGov.branchDeleteRestricted,
            }
          );
          setStatusMsg(
            `Applied live GitHub branch protection rules on ${connection.owner}/${connection.repo}@${connection.branch || 'main'}.`
          );
        });
      }
    }
  };

  const renderTreeNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.isDir) {
        const isOpen = Boolean(expandedDirs[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() =>
                setExpandedDirs((prev) => ({ ...prev, [node.path]: !prev[node.path] }))
              }
              className="w-full flex items-center gap-1.5 py-1 px-2 rounded-md text-xs text-[var(--dn-text)] hover:bg-white/5 text-left"
              style={{ paddingLeft: `${depth * 14 + 8}px` }}
            >
              {isOpen ? (
                <ChevronDown className="w-3 h-3 text-[var(--dn-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3 h-3 text-[var(--dn-muted)] shrink-0" />
              )}
              {isOpen ? (
                <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              )}
              <span className="truncate font-mono">{node.name}</span>
            </button>
            {isOpen && renderTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      const active = selectedFilePath === node.path;
      const isDirtyLocal = files.some(
        (f) => f.path === node.path && f.content !== f.originalContent
      );
      return (
        <div
          key={node.path}
          className={`group flex items-center justify-between gap-1 py-1 pr-1.5 rounded-md text-xs cursor-pointer ${
            active ? 'dn-surface-2 text-[var(--dn-text)] border border-[var(--dn-border)]' : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)] hover:bg-white/5'
          }`}
          style={{ paddingLeft: `${depth * 14 + 22}px` }}
          onClick={() => openFileInEditor(node.path)}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span className="truncate font-mono">{node.name}</span>
            {isDirtyLocal && <span className="text-amber-400 text-[10px]">●</span>}
          </div>
          <div className="hidden group-hover:flex items-center gap-1 shrink-0">
            <button
              type="button"
              title="Rename file"
              onClick={(ev) => {
                ev.stopPropagation();
                setRenameTarget(node.path);
                setRenameValue(node.path);
              }}
              className="p-0.5 rounded hover:text-cyan-300"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="Delete file"
              onClick={(ev) => {
                ev.stopPropagation();
                handleDeleteTargetFile(node.path);
              }}
              className="p-0.5 rounded hover:text-red-400"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      );
    });

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-7 max-w-7xl mx-auto w-full space-y-5">
      {/* Header + Live Repo Selector + Create New Repository */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dn-border)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--dn-text)]">
            GitHub Repositories & File Studio
          </h1>
          <p className="text-sm text-[var(--dn-muted)] mt-0.5">
            Live file explorer, in-browser editor, direct GitHub REST commits, branches, PRs, and governance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {myRepos.length > 0 && (
            <select
              aria-label="Select GitHub Repository"
              value={connection.owner && connection.repo ? `${connection.owner}/${connection.repo}` : ''}
              onChange={(e) => {
                const match = myRepos.find((r) => r.full_name === e.target.value);
                if (match) {
                  onSelectRepo({
                    owner: match.owner.login,
                    repo: match.name,
                    branch: match.default_branch || 'main',
                  });
                }
              }}
              className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono max-w-[240px] cursor-pointer"
            >
              <option value="" className="bg-[#12131A] text-white">
                Select GitHub Repo ({myRepos.length})
              </option>
              {myRepos.map((r) => (
                <option key={r.id} value={r.full_name} className="bg-[#12131A] text-white">
                  {r.full_name} {r.private ? '🔒' : ''}
                </option>
              ))}
            </select>
          )}

          {githubAccounts.length > 0 && (
            <select
              aria-label="Switch GitHub Account"
              onChange={(e) => {
                const match = githubAccounts.find((a) => a.id === e.target.value);
                if (match) onSwitchGithubAccount(match);
              }}
              className="dn-surface-2 border rounded-lg px-2.5 py-2 text-xs"
            >
              <option value="">Switch Account ({githubAccounts.length})</option>
              {githubAccounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-[#12131A] text-white">
                  {acc.label} (@{acc.username})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setCreateRepoModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ Create New Repository</span>
          </button>

          <button
            type="button"
            onClick={refreshActiveRepo}
            disabled={loading || !githubToken}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {!githubToken && (
        <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/50 text-xs text-amber-200">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Connect your GitHub account to pick a repository, commit files and build APKs. Local workspace files remain browsable below.
            </span>
            <ConnectGitHubButton />
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/50 text-xs text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-950/30 border border-red-800/50 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Quick Target Repo Bar + Active Repo Meta */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ownerInput.trim() || !repoInput.trim()) return;
            onSelectRepo({
              owner: ownerInput.trim(),
              repo: repoInput.trim(),
              branch: branchInput.trim() || 'main',
            });
          }}
          className="lg:col-span-7 p-3.5 rounded-xl dn-glass border grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
        >
          <div>
            <label className="block text-[11px] text-[var(--dn-muted)] mb-1">Owner</label>
            <input
              type="text"
              value={ownerInput}
              onChange={(e) => setOwnerInput(e.target.value)}
              placeholder="octocat"
              className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--dn-muted)] mb-1">Repository</label>
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="my-android-app"
              className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--dn-muted)] mb-1">Branch</label>
            <input
              type="text"
              value={branchInput}
              onChange={(e) => setBranchInput(e.target.value)}
              placeholder="main"
              className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white h-[30px]"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            Connect
          </button>
        </form>

        <div className="lg:col-span-5 p-3.5 rounded-xl dn-glass border flex flex-wrap items-center justify-between gap-2">
          {repoMeta ? (
            <>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <a
                    href={repoMeta.html_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold hover:underline flex items-center gap-1 truncate"
                  >
                    <span className="truncate">{repoMeta.full_name}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      if (repoMeta.private) {
                        setConfirmMakePublicOpen(true);
                        return;
                      }
                      runAction(async () => {
                        const updated = await updateRepoVisibility(connection, githubToken, true);
                        setRepoMeta({ ...repoMeta, private: updated.private });
                        onRepoVisibilityUpdated?.(updated.private);
                        setStatusMsg('Visibility switched to Private via GitHub REST API.');
                      });
                    }}
                    className={`text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 transition-colors ${
                      repoMeta.private
                        ? 'bg-emerald-950/50 text-emerald-300 border-emerald-700/50'
                        : 'bg-amber-950/50 text-amber-300 border-amber-700/50'
                    }`}
                    title="Click to toggle repository visibility (PATCH /repos/{owner}/{repo})"
                  >
                    {repoMeta.private ? 'Private · Switch to Public' : 'Public · Switch to Private'}
                  </button>
                </div>
                <div className="text-[11px] text-[var(--dn-muted)] tabular-nums">
                  {repoMeta.stargazers_count}★ · {repoMeta.forks_count} forks · {repoMeta.open_issues_count} issues
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    runAction(async () => {
                      const starred = await toggleStarRepo(connection, githubToken);
                      setStatusMsg(starred ? 'Starred repository.' : 'Removed star.');
                      await refreshActiveRepo();
                    })
                  }
                  className="p-1.5 rounded-lg dn-surface-2 border"
                  title="Star"
                >
                  <Star className="w-3.5 h-3.5 text-amber-400" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runAction(async () => {
                      const res = await forkRepo(connection, githubToken);
                      setStatusMsg(`Forked to ${res.full_name}`);
                    })
                  }
                  className="p-1.5 rounded-lg dn-surface-2 border"
                  title="Fork"
                >
                  <GitFork className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runAction(async () => {
                      await watchRepo(connection, githubToken);
                      setStatusMsg('Subscribed to repository notifications.');
                    })
                  }
                  className="p-1.5 rounded-lg dn-surface-2 border"
                  title="Watch"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--dn-muted)]">
              Connect a repository to inspect GitHub stats, branches, issues, and live files.
            </div>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 p-1 dn-surface-2 border rounded-lg w-fit overflow-x-auto">
        {(
          [
            ['files', `Code & Files (${combinedPaths.length})`],
            ['overview', `Repositories (${myRepos.length})`],
            ['branches', `Branches (${branches.length})`],
            ['issues', `Issues (${issues.length})`],
            ['prs', `Pull Requests (${prs.length})`],
            ['governance', 'Governance'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
              subTab === id ? 'dn-glass text-[var(--dn-text)] border' : 'text-[var(--dn-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* CODE & FILES TAB — Full GitHub-Style Explorer + In-Browser Editor */}
      {subTab === 'files' && (
        <div className="space-y-3">
          {/* Action Toolbar */}
          <div className="p-3 rounded-xl dn-glass border flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCreateFileOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border hover:opacity-90"
              >
                <FilePlus className="w-3.5 h-3.5 text-cyan-400" />
                <span>+ New File</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateFolderOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border hover:opacity-90"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>+ New Folder</span>
              </button>
              <button
                type="button"
                onClick={() => uploadFilesInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border hover:opacity-90"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                <span>Upload Files</span>
              </button>
              <button
                type="button"
                onClick={() => uploadFolderInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border hover:opacity-90"
              >
                <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                <span>Upload Folder</span>
              </button>
              <button
                type="button"
                onClick={() => uploadZipInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border hover:opacity-90"
              >
                <FileArchive className="w-3.5 h-3.5 text-purple-400" />
                <span>Upload ZIP</span>
              </button>

              <input
                ref={uploadFilesInputRef}
                type="file"
                multiple
                onChange={(e) => handleUploadFilesOrFolder(e, false)}
                className="hidden"
              />
              <input
                ref={uploadFolderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                onChange={(e) => handleUploadFilesOrFolder(e, true)}
                className="hidden"
              />
              <input
                ref={uploadZipInputRef}
                type="file"
                accept=".zip"
                onChange={handleUploadZip}
                className="hidden"
              />
            </div>

            <div className="text-[11px] font-mono text-[var(--dn-muted)]">
              {connection.owner && connection.repo
                ? `${connection.owner}/${connection.repo}@${connection.branch || 'main'}`
                : 'Local Workspace Mode'}
            </div>
          </div>

          {/* File Tree + Code Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[520px]">
            {/* Hierarchical File Browser */}
            <div className="lg:col-span-4 rounded-xl dn-glass border flex flex-col overflow-hidden max-h-[580px]">
              <div className="px-3.5 py-2.5 border-b border-[var(--dn-border)] dn-surface-2 flex items-center justify-between text-xs font-semibold">
                <span>Repository File Tree</span>
                <span className="font-mono text-[11px] text-[var(--dn-muted)]">
                  {combinedPaths.length} files
                </span>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {fileTree.length === 0 ? (
                  <div className="p-4 text-xs text-[var(--dn-muted)] text-center">
                    No files yet. Create a file or upload a ZIP project.
                  </div>
                ) : (
                  renderTreeNodes(fileTree)
                )}
              </div>
            </div>

            {/* In-Browser Code Editor + Commit & Save */}
            <div className="lg:col-span-8 rounded-xl dn-glass border flex flex-col overflow-hidden min-h-[520px] max-h-[580px]">
              {selectedFilePath ? (
                <>
                  <div className="px-3.5 py-2.5 border-b border-[var(--dn-border)] dn-surface-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span className="text-xs font-mono truncate">{selectedFilePath}</span>
                      {editorDirty && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/50 text-amber-300 border border-amber-700/40">
                          Modified
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRenameTarget(selectedFilePath);
                          setRenameValue(selectedFilePath);
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg dn-glass border text-xs"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Rename</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTargetFile(selectedFilePath)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-950/40 border border-red-800/40 text-red-300 text-xs"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  {fileLoading ? (
                    <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[var(--dn-muted)]">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Fetching file content from GitHub...</span>
                    </div>
                  ) : editorIsBase64 ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
                      <div className="text-xs font-semibold">Binary Asset ({selectedFilePath})</div>
                      {/\.(png|jpe?g|webp|gif|ico)$/i.test(selectedFilePath) &&
                        editorContent &&
                        !editorContent.startsWith('(') && (
                          <img
                            src={`data:image/png;base64,${editorContent}`}
                            alt={selectedFilePath}
                            className="w-24 h-24 rounded-2xl object-contain border border-[var(--dn-border)] p-1 bg-black/40"
                          />
                        )}
                      <p className="text-xs text-[var(--dn-muted)]">
                        Binary files are synced safely in Base64 without UTF-8 corruption.
                      </p>
                    </div>
                  ) : (
                    <textarea
                      value={editorContent}
                      onChange={(e) => {
                        setEditorContent(e.target.value);
                        setEditorDirty(true);
                      }}
                      spellCheck={false}
                      className="flex-1 w-full p-4 bg-black/30 font-mono text-xs leading-6 text-[var(--dn-text)] resize-none focus:outline-none overflow-auto"
                    />
                  )}

                  {/* Commit Message + Commit & Save Button */}
                  <div className="p-3 border-t border-[var(--dn-border)] dn-surface-2 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      placeholder={`Commit message for ${selectedFilePath}`}
                      className="flex-1 min-w-[200px] dn-glass border rounded-lg px-3 py-1.5 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={loading || editorIsBase64}
                      onClick={handleCommitSaveFile}
                      className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50"
                      style={{ backgroundColor: 'var(--dn-accent)' }}
                    >
                      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>
                        {githubToken.trim() && connection.owner && connection.repo
                          ? 'Commit & Save to GitHub'
                          : 'Save to Workspace'}
                      </span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2 text-[var(--dn-muted)]">
                  <FileCode2 className="w-9 h-9 opacity-30" />
                  <div className="text-sm font-medium text-[var(--dn-text)]">
                    Select any file to edit & commit live
                  </div>
                  <p className="text-xs max-w-md">
                    Browse repository folders on the left, or upload files, folders, and ZIP archives directly into your GitHub repo and AI Studio workspace.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleCreateRepoSubmit} className="p-5 rounded-xl dn-glass border space-y-4">
            <h2 className="text-sm font-semibold">Create New Repository</h2>
            <div className="space-y-3">
              <input
                type="text"
                value={newRepoName}
                onChange={(e) => setNewRepoName(e.target.value)}
                placeholder="Repository name (e.g. devnova-wallet)"
                className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                value={newRepoDesc}
                onChange={(e) => setNewRepoDesc(e.target.value)}
                placeholder="Description"
                className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs"
              />
              <label className="flex items-center gap-2 text-xs text-[var(--dn-muted)]">
                <input
                  type="checkbox"
                  checked={newRepoPrivate}
                  onChange={(e) => setNewRepoPrivate(e.target.checked)}
                />
                <span>Private repository (Default)</span>
              </label>
              <button
                type="submit"
                disabled={loading || !newRepoName.trim()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create on GitHub</span>
              </button>
            </div>
          </form>

          <div className="p-5 rounded-xl dn-glass border space-y-3">
            <h2 className="text-sm font-semibold">Your GitHub Repositories</h2>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {myRepos.length === 0 ? (
                <div className="text-xs text-[var(--dn-muted)]">No repositories loaded yet.</div>
              ) : (
                myRepos.map((r) => (
                  <div
                    key={r.id}
                    className="p-2.5 rounded-lg dn-surface-2 border flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono truncate">{r.full_name}</div>
                      <div className="text-[11px] text-[var(--dn-muted)]">
                        {r.private ? 'Private' : 'Public'} · {r.default_branch} · {r.stargazers_count} stars
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectRepo({
                          owner: r.owner.login,
                          repo: r.name,
                          branch: r.default_branch || 'main',
                        });
                        setSubTab('files');
                      }}
                      className="px-2.5 py-1 rounded text-xs font-medium text-white shrink-0"
                      style={{ backgroundColor: 'var(--dn-accent)' }}
                    >
                      Open Files
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'branches' && (
        <div className="p-5 rounded-xl dn-glass border space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newBranchName}
              onChange={(e) => setNewBranchName(e.target.value)}
              placeholder="feature/new-screen"
              className="flex-1 min-w-[200px] dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
            />
            <button
              type="button"
              disabled={!newBranchName.trim() || loading}
              onClick={() =>
                runAction(async () => {
                  await createBranch(connection, githubToken, newBranchName.trim());
                  setStatusMsg(`Branch ${newBranchName} created.`);
                  setNewBranchName('');
                  await refreshActiveRepo();
                })
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              Create Branch
            </button>
          </div>
          <div className="space-y-1.5">
            {branches.map((b) => (
              <div key={b.name} className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <GitBranch className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
                  <span>{b.name}</span>
                  {b.protected && <span className="text-[11px] text-amber-400">· Protected</span>}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectRepo({ ...connection, branch: b.name })}
                  className="text-xs font-medium hover:underline"
                  style={{ color: 'var(--dn-accent)' }}
                >
                  {connection.branch === b.name ? 'Active' : 'Checkout'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'issues' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="p-5 rounded-xl dn-glass border space-y-3 h-fit">
            <h2 className="text-sm font-semibold">New Issue</h2>
            <input
              type="text"
              value={issueTitle}
              onChange={(e) => setIssueTitle(e.target.value)}
              placeholder="Issue title"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs"
            />
            <textarea
              rows={4}
              value={issueBody}
              onChange={(e) => setIssueBody(e.target.value)}
              placeholder="Describe bug or requested feature..."
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={!issueTitle.trim() || loading}
              onClick={() =>
                runAction(async () => {
                  const res = await createIssue(connection, githubToken, issueTitle.trim(), issueBody);
                  setStatusMsg(`Created issue #${res.number}`);
                  setIssueTitle('');
                  setIssueBody('');
                  await refreshActiveRepo();
                })
              }
              className="w-full py-2 rounded-lg text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              Submit Issue
            </button>
          </div>

          <div className="lg:col-span-2 space-y-2">
            {issues.map((iss) => (
              <div key={iss.number} className="p-4 rounded-xl dn-glass border flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <CircleDot
                      className={`w-3.5 h-3.5 shrink-0 ${iss.state === 'open' ? 'text-emerald-400' : 'text-[var(--dn-muted)]'}`}
                    />
                    <span className="font-mono text-[var(--dn-muted)]">#{iss.number}</span>
                    <a
                      href={iss.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium hover:underline truncate"
                    >
                      {iss.title}
                    </a>
                  </div>
                  <div className="text-xs text-[var(--dn-muted)]">
                    Opened by {iss.user.login} · {iss.state}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAiIssueToCode(iss.number, iss.title, iss.body || '')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold dn-surface-2 border shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
                  <span>AI Issue-to-Code</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'prs' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="p-5 rounded-xl dn-glass border space-y-3 h-fit">
            <h2 className="text-sm font-semibold">Open Pull Request</h2>
            <input
              type="text"
              value={prTitle}
              onChange={(e) => setPrTitle(e.target.value)}
              placeholder="PR title"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={prHead}
                onChange={(e) => setPrHead(e.target.value)}
                placeholder="head branch"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                value={prBase}
                onChange={(e) => setPrBase(e.target.value)}
                placeholder="base (main)"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
            <textarea
              rows={3}
              value={prBody}
              onChange={(e) => setPrBody(e.target.value)}
              placeholder="Summary of changes..."
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={!prTitle.trim() || !prHead.trim() || loading}
              onClick={() =>
                runAction(async () => {
                  const res = await createPullRequest(
                    connection,
                    githubToken,
                    prTitle.trim(),
                    prHead.trim(),
                    prBase.trim() || 'main',
                    prBody
                  );
                  setStatusMsg(`Created PR #${res.number}`);
                  setPrTitle('');
                  setPrBody('');
                  await refreshActiveRepo();
                })
              }
              className="w-full py-2 rounded-lg text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              Create Pull Request
            </button>
          </div>

          <div className="lg:col-span-2 space-y-2">
            {prs.map((pr) => (
              <div key={pr.number} className="p-4 rounded-xl dn-glass border flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <GitPullRequest className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--dn-accent)' }} />
                    <span className="font-mono text-[var(--dn-muted)]">#{pr.number}</span>
                    <a
                      href={pr.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium hover:underline truncate"
                    >
                      {pr.title}
                    </a>
                  </div>
                  <div className="text-xs text-[var(--dn-muted)] font-mono">
                    {pr.head.ref} → {pr.base.ref} · {pr.state}
                  </div>
                </div>
                {pr.state === 'open' && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      runAction(async () => {
                        await mergePullRequest(connection, githubToken, pr.number);
                        setStatusMsg(`Merged PR #${pr.number}`);
                        await refreshActiveRepo();
                      })
                    }
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 text-emerald-300 border border-emerald-700/50"
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Squash Merge</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'governance' && (
        <div className="space-y-6">
          <div className="p-5 rounded-xl dn-glass border space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Shield className="w-4 h-4 text-emerald-400" />
                <span>Repository Governance & Branch Security</span>
              </div>
              {connection.owner && connection.repo && (
                <button
                  type="button"
                  disabled={loading || !githubToken}
                  onClick={() =>
                    runAction(async () => {
                      await applyBranchProtection(
                        connection,
                        githubToken,
                        connection.branch || 'main',
                        {
                          requirePrReviews: governance.prReviewRequired,
                          allowForcePush: !governance.forcePushDisabled,
                          allowDeletions: !governance.branchDeleteRestricted,
                        }
                      );
                      setStatusMsg(`Enforced GitHub Branch Protection on ${connection.branch || 'main'}.`);
                      await refreshActiveRepo();
                    })
                  }
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Apply Protection to GitHub
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {(
                [
                  ['defaultRepoPrivate', 'Default Private Repositories', 'Create new repositories private by default'],
                  ['collaboratorAccessRestricted', 'Restrict Collaborator Access', 'Only allow explicitly invited team members'],
                  ['mainBranchProtected', 'Main Branch Protection', 'Require status checks before merging'],
                  ['forcePushDisabled', 'Disable Force Push', 'Prevent history rewriting on protected branches'],
                  ['branchDeleteRestricted', 'Restrict Branch Deletion', 'Block accidental main/release branch removal'],
                  ['commitSigningEnabled', 'Require Commit Signing (GPG/SSH)', 'Flag unsigned commits in governance audit'],
                  ['prReviewRequired', 'PR Review Required', 'Require at least 1 approval before squash merge'],
                  ['minimumTokenPermissions', 'Minimum Token Permissions', 'Enforce least-privilege GitHub token scopes'],
                  ['secretScanningEnabled', 'GitHub Secret Scanning', 'Scan commits for leaked credentials'],
                  ['pushProtectionEnabled', 'Push Protection', 'Block pushes containing detected API tokens'],
                  ['autoRepoBackup', 'Automatic Repository Backup', 'Snapshot files locally prior to every commit'],
                ] as const
              ).map(([key, title, desc]) => (
                <label
                  key={key}
                  className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="font-medium text-[var(--dn-text)]">{title}</div>
                    <div className="text-[11px] text-[var(--dn-muted)]">{desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={governance[key]}
                    onChange={() => toggleGov(key)}
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-xl dn-glass border space-y-3 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Users className="w-4 h-4 text-cyan-400" />
              <span>Multiple GitHub Accounts</span>
            </div>
            <p className="text-[var(--dn-muted)]">
              Each account you sign in with is added to the account switcher automatically.
            </p>
            <ConnectGitHubButton label="Connect another GitHub account" />
          </div>

          {connection.owner && connection.repo && (
            <div className="p-5 rounded-xl bg-red-950/20 border border-red-800/50 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-red-300">
                <Trash2 className="w-4 h-4" />
                <span>Danger Zone: Delete Connected Repository</span>
              </div>
              <p className="text-[var(--dn-muted)]">
                Type <span className="font-mono text-red-300">{connection.owner}/{connection.repo}</span> below to permanently delete this repository on GitHub.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder={`${connection.owner}/${connection.repo}`}
                  className="flex-1 min-w-[220px] dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                />
                <button
                  type="button"
                  disabled={
                    loading ||
                    deleteConfirmText.trim() !== `${connection.owner}/${connection.repo}`
                  }
                  onClick={() =>
                    runAction(async () => {
                      await deleteRepository(connection, githubToken);
                      setDeleteConfirmText('');
                      setStatusMsg(`Deleted ${connection.owner}/${connection.repo}.`);
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-semibold"
                >
                  Confirm Permanent Delete
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Create Repository Modal */}
      {createRepoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateRepoSubmit} className="w-full max-w-md dn-glass border rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Create New GitHub Repository</h3>
              <button type="button" onClick={() => setCreateRepoModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={newRepoName}
              onChange={(e) => setNewRepoName(e.target.value)}
              placeholder="Repository name (e.g. devnova-ai-app)"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
              autoFocus
            />
            <input
              type="text"
              value={newRepoDesc}
              onChange={(e) => setNewRepoDesc(e.target.value)}
              placeholder="Optional description"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2"
            />
            <label className="flex items-center gap-2 text-[var(--dn-muted)]">
              <input
                type="checkbox"
                checked={newRepoPrivate}
                onChange={(e) => setNewRepoPrivate(e.target.checked)}
              />
              <span>Private repository (Recommended Default)</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateRepoModalOpen(false)}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !newRepoName.trim()}
                className="px-4 py-1.5 rounded-lg text-white font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Create Repository
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create New File Modal */}
      {createFileOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateFileSubmit} className="w-full max-w-lg dn-glass border rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Create New File</h3>
              <button type="button" onClick={() => setCreateFileOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="Path (e.g. app/src/main/java/com/devnova/app/HomeScreen.kt)"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
              autoFocus
            />
            <textarea
              rows={7}
              value={newFileContent}
              onChange={(e) => setNewFileContent(e.target.value)}
              placeholder="Initial file content..."
              className="w-full dn-surface-2 border rounded-lg p-3 font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateFileOpen(false)}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !newFilePath.trim()}
                className="px-4 py-1.5 rounded-lg text-white font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Create & Commit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create New Folder Modal */}
      {createFolderOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateFolderSubmit} className="w-full max-w-sm dn-glass border rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Create New Folder</h3>
              <button type="button" onClick={() => setCreateFolderOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={newFolderPath}
              onChange={(e) => setNewFolderPath(e.target.value)}
              placeholder="Folder path (e.g. app/src/main/res/drawable)"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateFolderOpen(false)}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !newFolderPath.trim()}
                className="px-4 py-1.5 rounded-lg text-white font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Create Folder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename File Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleRenameSubmit} className="w-full max-w-md dn-glass border rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Rename File</h3>
              <button type="button" onClick={() => setRenameTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[11px] font-mono text-[var(--dn-muted)] truncate">
              From: {renameTarget}
            </div>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !renameValue.trim()}
                className="px-4 py-1.5 rounded-lg text-white font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Rename File
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Private -> Public Visibility Modal */}
      {confirmMakePublicOpen && repoMeta && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md dn-glass border rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-amber-300">Make Repository Public?</h3>
              <button type="button" onClick={() => setConfirmMakePublicOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[var(--dn-muted)] leading-relaxed">
              You are about to make{' '}
              <span className="font-mono text-[var(--dn-text)]">{repoMeta.full_name}</span>{' '}
              public via GitHub API. Anyone on GitHub will be able to read the source code and commit history.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmMakePublicOpen(false)}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border"
              >
                Keep Private
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmMakePublicOpen(false);
                  runAction(async () => {
                    const updated = await updateRepoVisibility(connection, githubToken, false);
                    setRepoMeta({ ...repoMeta, private: updated.private });
                    onRepoVisibilityUpdated?.(updated.private);
                    setStatusMsg(`Repository ${repoMeta.full_name} is now Public.`);
                  });
                }}
                className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
              >
                Confirm Make Public
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
