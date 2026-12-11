import { telegramSummary } from "@/lib/telegram-config";
import { sessionEmail } from "@/lib/email-auth";
import { calculate, example } from "@/lib/insurance";
import AuthScreen from "./_components/auth-screen";
import Portal from "./_components/portal";

export const dynamic = "force-dynamic";

export default async function Home() {
  const email = await sessionEmail();
  if (!email) return <AuthScreen />;
  return <Portal example={example} initialOffers={calculate(example)} telegramConfigured={Boolean(await telegramSummary())} />;
}
