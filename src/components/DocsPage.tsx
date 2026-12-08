import { Github, Moon, Sun } from "lucide-react";
import { DeveloperSection } from "./DeveloperSection";

type Theme = "light" | "dark";

export function DocsPage({
  theme,
  onToggleTheme,
  onNavigateHome,
  onNavigateVerify,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  onNavigateHome: () => void;
  onNavigateVerify: () => void;
}) {
  const themeLabel =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#0a0a0a] dark:bg-[#0a0a0a] dark:text-neutral-100">
      <header className="w-full max-w-3xl mx-auto px-6 pt-8 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 hover:opacity-80 transition-opacity cursor-pointer"
        >
          <img
            src="/avatar.svg"
            alt="NoAuth"
            className="w-5 h-5 rounded-full dark:ring-1 dark:ring-white/15"
          />
          <span className="text-base font-semibold tracking-tight">noauth</span>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400">
            docs
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onNavigateVerify}
            className="px-3 py-1.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors cursor-pointer"
          >
            Verify chat
          </button>
          <a
            href="https://github.com/uriva/noauth"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open source on GitHub"
            title="Open source on GitHub"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white transition-colors"
          >
            <Github className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </a>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={themeLabel}
            title={themeLabel}
            className="inline-flex items-center justify-center p-1.5 rounded-full text-neutral-400 hover:text-black hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-900 transition-colors cursor-pointer"
          >
            {theme === "dark" ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      <main className="w-full max-w-3xl mx-auto flex-1 px-6 py-10 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
            Developers
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
            Add proof-of-profile sign-in to your app. Free forever, MIT
            licensed, no OAuth app approval.
          </p>
        </div>

        <DeveloperSection />

        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
            Self-hosting
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
            NoAuth runs on Cloudflare Workers + D1. Create a D1 database,
            apply the migrations in the repo, set the{" "}
            <span className="font-mono-code">VAULT_ENCRYPTION_KEY</span>{" "}
            secret, and deploy. Full steps are in the README.
          </p>
          <a
            href="https://github.com/uriva/noauth"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block text-xs font-medium text-neutral-700 dark:text-neutral-200 underline underline-offset-2 hover:text-black dark:hover:text-white"
          >
            github.com/uriva/noauth
          </a>
        </section>
      </main>

      <footer className="w-full max-w-3xl mx-auto px-6 pb-8 text-xs text-neutral-400 dark:text-neutral-500">
        <span>
          noauth.uriv.me · Free forever · Open source (MIT)
        </span>
      </footer>
    </div>
  );
}
