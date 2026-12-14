import { DeveloperSection } from "./DeveloperSection";

export function DocsPage() {
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="space-y-1.5">
        <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
          Developers
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Add proof-of-profile sign-in to your app. Free forever, MIT licensed,
          no OAuth app approval.
        </p>
      </div>

      <DeveloperSection />

      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
          Self-hosting
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          NoAuth runs on Cloudflare Workers + D1. Create a D1 database, apply
          the migrations in the repo, and deploy. Private keys stay strictly on
          user devices, so no server encryption secret is needed. Full steps are
          in the README.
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
    </div>
  );
}
