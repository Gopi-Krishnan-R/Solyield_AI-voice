import { useEffect, useState, type ReactNode } from "react";
import {
  MenuIcon,
  MessageSquareIcon,
  MicIcon,
  SolYieldMark,
  VolumeIcon,
  XIcon,
} from "./Icons";

export type AppMode = "asr" | "tts" | "assistant";

interface AppShellProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  children: ReactNode;
}

interface NavItemConfig {
  id: AppMode;
  label: string;
  caption: string;
  badge?: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: "asr",
    label: "Speech to Text",
    caption: "Whisper base (q8)",
    icon: <MicIcon />,
  },
  {
    id: "tts",
    label: "Text to Speech",
    caption: "SpeechT5 + HiFi-GAN",
    icon: <VolumeIcon />,
  },
  {
    id: "assistant",
    label: "Voice Assistant",
    caption: "Local conversation",
    badge: "Shell",
    icon: <MessageSquareIcon />,
  },
];

function BrandHeader() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <SolYieldMark />
      </div>
      <div className="brand-text">
        <span className="brand-title">SolYield Voice</span>
        <span className="brand-subtitle">Local Speech Studio</span>
      </div>
    </div>
  );
}

function OfflineStatusCard() {
  return (
    <div className="offline-card">
      <div className="offline-card-header">
        <span className="offline-dot" aria-hidden="true" />
        <span>Offline Runtime</span>
      </div>
      <p className="offline-card-detail">
        All inference runs locally in browser WebAssembly. Remote model downloads
        are disabled.
      </p>
      <div className="offline-card-meta">
        <span className="offline-pill">/models/</span>
        <span className="offline-pill">ONNX WASM</span>
      </div>
    </div>
  );
}

export default function AppShell({
  mode,
  onModeChange,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawerOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen]);

  function selectMode(nextMode: AppMode) {
    onModeChange(nextMode);
    setDrawerOpen(false);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Workspace sidebar">
        <div className="sidebar-top">
          <BrandHeader />

          <div>
            <div className="nav-section-label">Voice Tools</div>
            <nav className="nav-list" aria-label="Voice tools">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="nav-item"
                  onClick={() => selectMode(item.id)}
                  aria-current={mode === item.id ? "page" : undefined}
                >
                  <span className="nav-item-icon">{item.icon}</span>
                  <span className="nav-item-content">
                    <span className="nav-item-title">{item.label}</span>
                    <span className="nav-item-caption">{item.caption}</span>
                  </span>
                  {item.badge && (
                    <span className="nav-item-badge">{item.badge}</span>
                  )}
                </button>
              ))}
            </nav>
          </div>
        </div>

        <div className="sidebar-footer">
          <OfflineStatusCard />
        </div>
      </aside>

      <div className="workspace-container">
        <header className="mobile-header">
          <div className="mobile-header-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
            >
              <MenuIcon />
            </button>
            <span className="brand-title">SolYield Voice</span>
          </div>

          <div className="mobile-offline-pill">
            <span className="offline-dot" aria-hidden="true" />
            <span>Offline</span>
          </div>
        </header>

        <nav className="mobile-tabs" aria-label="Quick mode switch">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="mobile-tab"
              onClick={() => selectMode(item.id)}
              aria-current={mode === item.id ? "page" : undefined}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {drawerOpen && (
          <div
            className="mobile-drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
          >
            <div
              className="mobile-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
              onClick={(event) => event.stopPropagation()}
            >
              <div>
                <div className="mobile-drawer-head">
                  <BrandHeader />
                  <button
                    type="button"
                    className="mobile-menu-btn"
                    onClick={() => setDrawerOpen(false)}
                    aria-label="Close navigation menu"
                  >
                    <XIcon />
                  </button>
                </div>

                <div className="nav-section-label">Voice Tools</div>
                <nav className="nav-list" aria-label="Mobile voice tools">
                  {NAV_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="nav-item"
                      onClick={() => selectMode(item.id)}
                      aria-current={mode === item.id ? "page" : undefined}
                    >
                      <span className="nav-item-icon">{item.icon}</span>
                      <span className="nav-item-content">
                        <span className="nav-item-title">{item.label}</span>
                        <span className="nav-item-caption">{item.caption}</span>
                      </span>
                      {item.badge && (
                        <span className="nav-item-badge">{item.badge}</span>
                      )}
                    </button>
                  ))}
                </nav>
              </div>

              <div className="sidebar-footer">
                <OfflineStatusCard />
              </div>
            </div>
          </div>
        )}

        <main className="workspace-main">{children}</main>
      </div>
    </div>
  );
}
