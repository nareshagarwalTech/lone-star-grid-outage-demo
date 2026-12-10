import type { Metadata } from "next";
import "./globals.css";
import { AppStateProvider } from "@/components/AppState";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Lone Star Grid — Demo Utility · Outage Risk",
  description: "Synthetic demo data — fictional utility. Not an EY or Eversource system.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        <AppStateProvider>
          <Shell>{children}</Shell>
        </AppStateProvider>
      </body>
    </html>
  );
}
