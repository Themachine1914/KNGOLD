"use client";

import Link from "next/link";
import { useState } from "react";
import { formatRD, round2 } from "@/lib/pricing";
import type { GuaranteeCheck } from "@/lib/types";
import { Button, Card } from "./ui";
import { CheckForm } from "./check-form";
import { CashForm } from "./cash-form";
import { CheckRow } from "./check-row";

/** Cobros de una factura: cheques de garantía o efectivo, sin mezclarlos. */
export function QuoteChecks({
  quoteId,
  quoteTotal,
  checks,
  canAdd,
  today,
}: {
  quoteId: string;
  quoteTotal: number;
  checks: GuaranteeCheck[];
  canAdd: boolean;
  today: string;
}) {
  const [adding, setAdding] = useState<"cheque" | "efectivo" | null>(null);
  const hasCash = checks.some((c) => c.method === "EFECTIVO");
  const hasCheck = checks.some((c) => c.method !== "EFECTIVO");
  const covered = round2(
    checks.filter((c) => c.status !== "DEVUELTO").reduce((s, c) => s + c.amount, 0)
  );
  const missing = round2(quoteTotal - covered);
  const title = hasCash ? "Efectivo" : "Cheques de garantía";
  const emptyText = "Todavía no hay cobros en esta factura.";
  const filledText =
    missing > 0.009
      ? `Cubren ${formatRD(covered)} de ${formatRD(quoteTotal)}. Faltan ${formatRD(missing)}.`
      : missing < -0.009
        ? `Suman ${formatRD(covered)}, ${formatRD(-missing)} más que la factura.`
        : `Cubren el total de la factura.`;

  return (
    <div className="space-y-2">
      <Card className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-ink">{checks.length === 0 ? "Cobros de la factura" : title}</p>
            <p className="text-sm text-muted">{checks.length === 0 ? emptyText : filledText}</p>
          </div>
          <Link href="/cobros/guia" prefetch={false} className="shrink-0 text-sm font-semibold text-gold-dark">
            Guía
          </Link>
        </div>

        {checks.length > 0 ? (
          <ul className="space-y-2">
            {checks.map((c) => (
              <li key={`${c.id}-${c.updatedAt}`}>
                <CheckRow check={c} showInvoice={false} today={today} />
              </li>
            ))}
          </ul>
        ) : null}

        {canAdd && !adding ? (
          <div className="grid gap-2">
            {!hasCash ? (
              <Button type="button" variant="secondary" className="w-full" onClick={() => setAdding("cheque")}>
                Agregar cheque
              </Button>
            ) : null}
            {!hasCheck ? (
              <Button type="button" variant="secondary" className="w-full" onClick={() => setAdding("efectivo")}>
                Agregar efectivo
              </Button>
            ) : null}
          </div>
        ) : null}
      </Card>

      {adding === "cheque" ? (
        <CheckForm quoteId={quoteId} onCancel={() => setAdding(null)} />
      ) : null}
      {adding === "efectivo" ? (
        <CashForm quoteId={quoteId} today={today} onCancel={() => setAdding(null)} />
      ) : null}
    </div>
  );
}
