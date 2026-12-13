import type { Metadata } from "next";
import { Bricolage_Grotesque, Dancing_Script, Figtree, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { Attribution } from "@/components/attribution";
import { Cursor } from "@/components/cursor";
import { Header } from "@/components/header";
import { Pip } from "@/components/pip";
import { Scene } from "@/components/scene";
import { Shore } from "@/components/shore";
import { Surf } from "@/components/surf";
import { Providers } from "@/components/wallet";
import { deployment } from "@/lib/server/data";
import "./globals.css";

const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });
const dancing = Dancing_Script({ subsets: ["latin"], weight: ["700"], variable: "--font-dancing", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Drawbridge", template: "%s — Drawbridge" },
  description: "Solana vaults whose risk limits are enforced by programs, sized by how much can actually be sold.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const d = deployment();
  const label = d.deployed ? d.cluster : `${d.cluster}, not deployed`;
  return (
    <html lang="en" className={`${bricolage.variable} ${figtree.variable} ${jetbrains.variable} ${dancing.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <Providers endpoint={d.rpcUrl}>
          <Scene />
          <a href="#main" className="btn sr-only focus:not-sr-only">
            Skip to content
          </a>
          <Header cluster={label} />
          <main id="main" className="page flex-1 pt-8 pb-16">
            {children}
          </main>
          <footer>
            {/* The water: the island, Pip and, on the home page, what a depositor should know. */}
            <Shore />
            <div className="foot">
              <div className="page flex flex-wrap items-center justify-between gap-x-6">
                <Attribution />
                <p className="text-sm text-ink-3">
                  Devnet test tokens mirror mainnet market data. Attestors are run by the team.{" "}
                  <Link className="link" href="/methodology#limits">
                    Limits
                  </Link>
                </p>
              </div>
            </div>
          </footer>
          <Pip />
          <Surf />
          <Cursor />
        </Providers>
      </body>
    </html>
  );
}
