import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Страхование рассрочки · Сделка.РФ",
  description: "Предварительный расчёт и реестр страхования рассрочки",
  icons: { icon: "/insurance.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ru"><body>{children}</body></html>;
}
