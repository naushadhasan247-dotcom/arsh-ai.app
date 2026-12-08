import {
  LayoutDashboard,
  Code2,
  GitBranch,
  Package,
  ShieldCheck,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  Crown,
  Layers3,
  WandSparkles,
  FlaskConical,
} from 'lucide-react';
import type { NavSection } from '../types/devnova';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  stagedCount: number;
  isBuilding: boolean;
  emergencyLockdown: boolean;
  securityScore: number;
  isOwnerAdmin?: boolean;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'studio', label: 'AI Studio', shortLabel: 'Studio', icon: Code2 },
  { id: 'ai-studio-plus', label: 'All-in-One AI Studio', shortLabel: 'AI+', icon: WandSparkles },
  { id: 'repositories', label: 'Repositories', shortLabel: 'Repos', icon: GitBranch },
  { id: 'apks', label: 'APK & Build Vault', shortLabel: 'APKs', icon: Package },
  { id: 'secrets', label: 'App IDs & Monetization', shortLabel: 'App IDs', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
  { id: 'professional', label: 'Professional Workspace', shortLabel: 'Pro Hub', icon: Layers3 },
  { id: 'engineering', label: 'Engineering & Quality', shortLabel: 'Quality', icon: FlaskConical },
];

export function Sidebar({
  activeSection,
  onSelect,
  collapsed,
  onToggleCollapse,
  stagedCount,
  isBuilding,
  emergencyLockdown,
  securityScore,
  isOwnerAdmin = false,
}: SidebarProps) {
  const navItems = isOwnerAdmin
    ? [...NAV_ITEMS, { id: 'admin' as NavSection, label: 'Admin Revenue', shortLabel: 'Admin', icon: Crown }]
    : NAV_ITEMS;
  return (
    <>
      {/* Desktop Left Navigation Hub */}
      <aside
        className={`hidden md:flex flex-col shrink-0 dn-glass border-r transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="h-14 flex items-center justify-between px-4 border-b border-[var(--dn-border)]">
          {!collapsed && (
            <span className="text-sm font-bold tracking-tight whitespace-nowrap shrink-0">
              DevNova AI
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-md text-[var(--dn-muted)] hover:text-[var(--dn-text)] hover:bg-[var(--dn-surface-2)] transition-colors shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 py-3 px-2.5 space-y-1" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap border ${
                  active
                    ? 'dn-surface-2 text-[var(--dn-text)] dn-accent-glow'
                    : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)] hover:bg-[var(--dn-surface-2)] border-transparent'
                }`}
                style={active ? { borderColor: 'var(--dn-accent)' } : undefined}
              >
                <Icon
                  className="w-4 h-4 shrink-0"
                  style={active ? { color: 'var(--dn-accent)' } : undefined}
                />
                {!collapsed && <span className="truncate flex-1 text-left">{item.label}</span>}
                {!collapsed && item.id === 'studio' && stagedCount > 0 && (
                  <span
                    className="text-xs font-mono tabular-nums"
                    style={{ color: 'var(--dn-accent)' }}
                  >
                    {stagedCount}
                  </span>
                )}
                {!collapsed && item.id === 'apks' && isBuilding && (
                  <span className="text-xs font-mono text-amber-400">Live</span>
                )}
                {!collapsed && item.id === 'secrets' && (
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      emergencyLockdown
                        ? 'text-red-400'
                        : securityScore >= 80
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {emergencyLockdown ? 'LOCKED' : `${securityScore}%`}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="p-4 border-t border-[var(--dn-border)] text-xs text-[var(--dn-muted)] space-y-1.5">
            {emergencyLockdown ? (
              <div className="flex items-center gap-1.5 text-red-400 font-semibold">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Lockdown Active</span>
              </div>
            ) : (
              <div className="font-medium text-[var(--dn-text)]">Zero-Trust Cloud IDE</div>
            )}
            <div>Ctrl+K Command Palette</div>
          </div>
        )}
      </aside>

      {/* Mobile Bottom Navigation Bar (< 768px) */}
      <nav
        className={`md:hidden fixed bottom-0 inset-x-0 z-40 h-14 dn-glass border-t grid ${
          isOwnerAdmin ? 'grid-cols-10' : 'grid-cols-9'
        }`}
        aria-label="Mobile Navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors whitespace-nowrap"
              style={{ color: active ? 'var(--dn-accent)' : 'var(--dn-muted)' }}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-[54px]">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
