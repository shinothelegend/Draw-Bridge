import type { Metadata } from "next";
import { Archivo, Besley, IBM_Plex_Mono } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { Attribution } from "@/components/attribution";
import { Header } from "@/components/header";
import { Providers } from "@/components/wallet";
import { deployment } from "@/lib/server/data";
import "./globals.css";

const besley = Besley({ subsets: ["latin"], variable: "--font-besley", display: "swap" });
const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo", display: "swap" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Drawbridge", template: "%s — Drawbridge" },
  description: "Solana vaults whose risk limits are enforced by programs, sized by how much can actually be sold.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const d = deployment();
  const label = d.deployed ? d.cluster : `${d.cluster}, not deployed`;
  return (
    <html lang="en" className={`${besley.variable} ${archivo.variable} ${plex.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <Providers endpoint={d.rpcUrl}>
          <a href="#main" className="btn sr-only focus:not-sr-only">
            Skip to content
          </a>
          <Header cluster={label} />
          <main id="main" className="page flex-1 pt-8 pb-16">
            {children}
          </main>
          <footer className="border-t border-rule">
            <div className="page flex flex-wrap items-center justify-between gap-3 py-4">
              <Attribution />
              <p className="max-w-xl text-xs text-bone-3">
                Devnet test tokens mirror mainnet market data. Attestors are run by the team.{" "}
                <Link className="link" href="/methodology#limits">
                  Limits
                </Link>
              </p>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
