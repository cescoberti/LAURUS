import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });

/** Laurel-700, the same ground as the Home Screen tile. */
const BRAND = "#1f5138";

export const metadata: Metadata = {
  title: "LAURUS — EP Plenary Companion",
  description: "Less paperwork. More wins.",
  applicationName: "LAURUS",
  manifest: "/manifest.webmanifest",
  // Next emits `mobile-web-app-capable`. Safari still reads the prefixed
  // name when Add to Home Screen decides to open standalone.
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  appleWebApp: {
    capable: true,
    title: "LAURUS",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      // Setting icons here replaces the file-based favicon, so app/icon.svg is named again.
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: BRAND,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
