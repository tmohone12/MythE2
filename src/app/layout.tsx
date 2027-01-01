import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AppDataProvider } from "@/components/AppData";
import "./globals.css";

const sans = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "MythEngine",
  description: "Build a world as typed files, then read it as a story.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={sans.variable}>
        <AppDataProvider>{children}</AppDataProvider>
      </body>
    </html>
  );
}
