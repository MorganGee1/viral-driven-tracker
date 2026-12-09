export const dynamic = "force-dynamic";
export const metadata = { title: "Library", robots: { index: false, follow: false } };

/**
 * The video library has its own frame, like the generator. Every page inside checks for itself whether the
 * visitor may come in (lib/library/server.ts), because a frame like this one is not redrawn on every move
 * between pages and so cannot be the thing that keeps people out.
 */
export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return <div className="app-theme min-h-screen bg-bg">{children}</div>;
}
