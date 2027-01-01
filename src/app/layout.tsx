import type { Metadata } from "next";
import { Inter, Source_Serif_4 } from "next/font/google";
import { AppDataProvider } from "@/components/AppData";
import "./globals.css";

const sans = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const serif = Source_Serif_4({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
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
      <body className={`${sans.variable} ${serif.variable}`}>
        <AppDataProvider>{children}</AppDataProvider>
      </body>
    </html>
  );
}
