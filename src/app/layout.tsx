import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["200", "400", "500", "600", "700"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  icons: {
    icon: "/favicon.png",
    shortcut: "/favicon.png",
    apple: "/favicon.png",
  },
  title: "gbam! — Send naira. Gbam!",
  description:
    "Money wey dey land gbam! Zero fees. Gbam! A Solana-native, non-custodial stablecoin account with balances and spending in naira.",
  openGraph: {
    title: "gbam! — Send naira. Gbam!",
    description:
      "Money wey dey land gbam! Zero fees. Gbam! A Solana-native, non-custodial stablecoin account with balances and spending in naira.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "gbam! — Send naira. Gbam!",
    description:
      "Money wey dey land gbam! Zero fees. Gbam! A Solana-native, non-custodial stablecoin account with balances and spending in naira.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-canvas text-ink antialiased selection:bg-electric-iris/20 selection:text-ink transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
