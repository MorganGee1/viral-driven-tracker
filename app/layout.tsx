import type { Metadata } from "next";
import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: ${SITE.tagline}`, template: `%s · ${SITE.name}` },
  description:
    "Viral Driven Tracker is the Amazon attribution and creator measurement platform from Viral Driven Marketing Agency - FZCO. We set up Amazon Attribution for brands and give every creator their own tagged links. The brand sees the sales each of those links brought in.",
  openGraph: {
    title: `${SITE.name}: ${SITE.tagline}`,
    description: "Amazon Attribution setup, per-creator tracking links and sales reporting for brands selling on Amazon.",
    url: SITE.url,
    siteName: SITE.name,
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
