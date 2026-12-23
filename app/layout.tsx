import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import { SKIN_BOOTSTRAP_SCRIPT } from "@/lib/theme";
import "./globals.css";

const roboto = Roboto({
  subsets: ["latin", "latin-ext"],
  weight: ["300", "400", "500", "700", "900"],
  display: "swap",
  variable: "--font-roboto"
});

export const metadata: Metadata = {
  title: "Párovač ČSFD · Filmová databáza",
  description:
    "Nájde filmom z Filmovej databázy správnu stránku a hodnotenie na ČSFD a skontroluje odkazy na IMDb, TMDb a Rotten Tomatoes.",
  icons: { icon: "/favicon.svg" }
};

export const viewport: Viewport = {
  themeColor: "#1b1b1f",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html className={roboto.variable} data-skin="dark" lang="sk" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SKIN_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
