import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { listQuotesForChecks } from "@/lib/checks";
import { todayKeyDO } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { CashForm } from "@/components/cash-form";

export default async function NewCashPage({
  searchParams,
}: {
  searchParams: Promise<{ quote?: string }>;
}) {
  const session = await auth();
  if (!canManageChecks(session!.user.role)) redirect("/dashboard");

  const { quote } = await searchParams;
  const quotes = await listQuotesForChecks();
  const preselected = quote && quotes.some((q) => q.id === quote) ? quote : undefined;

  return (
    <div>
      <PageHeader
        title="Agregar efectivo"
        subtitle="Anota el dinero que ya recibiste. El pedido es opcional."
        action={
          <Link href="/cobros/guia" prefetch={false} className="shrink-0 pt-1 text-sm font-semibold text-gold-dark">
            Guía
          </Link>
        }
      />
      <CashForm quotes={quotes} quoteId={preselected} today={todayKeyDO()} />
      <Link
        href="/cobros"
        prefetch={false}
        className="mt-6 flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white"
      >
        Ver la proyección de cobros
      </Link>
    </div>
  );
}
