import type { Metadata } from "next";
import { Cairo } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import Header from "./components/Header";
import Footer from "./components/Footer";
import { LangProvider, type Lang } from "@/lib/i18n";

const cairo = Cairo({
  subsets: ["latin", "arabic"],
  weight: ["400", "700", "900"],
  variable: "--font-cairo",
});

export const metadata: Metadata = {
  title: "فروج الأمين",
  description: "أطيب فروج مشوي",
  openGraph: {
    title: "فروج الأمين",
    description: "أطيب فروج مشوي",
    images: [
      {
        url: "/og-image.png", // The path to your image
        width: 500,
        height: 500,
        alt: "فروج الأمين - أطيب فروج مشوي",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "فروج الأمين",
    description: "أطيب فروج مشوي",
    images: ["/og-image.png"], // The path to your image
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Arabic unless the visitor switched to English (the toggle sets this cookie)
  const lang: Lang = (await cookies()).get("lang")?.value === "en" ? "en" : "ar";

  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <body className={`${cairo.variable} antialiased bg-black text-white`}>
        <LangProvider initial={lang}>
          <Header />
          {children}
          <Footer />
        </LangProvider>
      </body>
    </html>
  );
}