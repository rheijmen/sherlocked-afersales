import type { Metadata, Viewport } from "next";
import ServiceWorker from "@/components/ServiceWorker";
import { DEBUG_OVERLAY_SCRIPT } from "@/lib/debug-overlay";
import "./globals.css";

export const metadata: Metadata = {
  title: "Beurs Shop",
  description: "Sherlocked host till: vouchers and shop items",
  applicationName: "Beurs Shop",
  appleWebApp: { capable: true, title: "Beurs Shop", statusBarStyle: "black-translucent" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#16171a",
  width: "device-width",
  initialScale: 1,
  // A till: no accidental pinch-zoom.
  maximumScale: 1,
  userScalable: false,
  // Draw under the translucent status bar; the CSS keeps content clear with safe-area insets.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&family=Manrope:wght@400;600;800&display=swap" rel="stylesheet" />
      </head>
      <body>
        {/* Diagnostics for a blank screen on an old tablet: only does something with ?debug=1. */}
        <script dangerouslySetInnerHTML={{ __html: DEBUG_OVERLAY_SCRIPT }} />
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
