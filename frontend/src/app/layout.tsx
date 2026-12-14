import { Suspense } from "react";
import type { Metadata } from "next";
import { Bricolage_Grotesque, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { CommandMenu } from "@/components/CommandMenu";
import { Navbar } from "@/components/Navbar";
import { SmoothScrollProvider } from "@/components/motion/SmoothScrollProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const bricolageGrotesque = Bricolage_Grotesque({
  variable: "--font-bricolage-grotesque",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "CohortZero — Consumer Simulation Optical Lab",
  description:
    "Precision Hybrid ML + DL + GenAI Consumer Behavior Lab powered by XGBoost, OpenAI CLIP, and MiniLM.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${bricolageGrotesque.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
      <body className="relative flex min-h-full flex-col overflow-x-hidden bg-[#0C0B0A] text-[#F4F1EA]">
        <SmoothScrollProvider>
          <TooltipProvider>
            <Suspense
              fallback={
                <div className="h-14 border-b border-[#2B2823] bg-[#0C0B0A]/85" />
              }
            >
              <Navbar />
            </Suspense>
            <div className="flex-1">{children}</div>
            <CommandMenu />
            <Toaster
              theme="dark"
              position="bottom-right"
              toastOptions={{
                style: {
                  background: "#141311",
                  border: "1px solid #2B2823",
                  color: "#F4F1EA",
                  fontSize: "12px",
                  boxShadow: "0 16px 36px -12px rgba(0, 0, 0, 0.72)",
                },
              }}
            />
          </TooltipProvider>
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
