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
  title: "ČSFD Matcher · Filmová databáza",
  description:
    "Párovanie TMDb exportu z Filmovej databázy s ČSFD odkazmi a hodnoteniami. Nahraj CSV alebo JSON, spusti párovanie a výsledok naimportuj späť do Filmy.",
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
