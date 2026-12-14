"use client";

import Link from "next/link";
import { useState } from "react";
import { formatRD, round2 } from "@/lib/pricing";
import type { GuaranteeCheck } from "@/lib/types";
import { Button, Card } from "./ui";
import { CheckForm } from "./check-form";
import { CheckRow } from "./check-row";

/** Cheques de garantía en el detalle de una factura. */
export function QuoteChecks({
  quoteId,
  quoteTotal,
  checks,
  canAdd,
}: {
  quoteId: string;
  quoteTotal: number;
  checks: GuaranteeCheck[];
  canAdd: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const covered = round2(
    checks.filter((c) => c.status !== "DEVUELTO").reduce((s, c) => s + c.amount, 0)
  );
  const missing = round2(quoteTotal - covered);

  return (
    <div className="space-y-2">
      <Card className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-ink">Cheques de garantía</p>
            <p className="text-sm text-muted">
              {checks.length === 0
                ? "Todavía no hay cheques en esta factura."
                : missing > 0.009
                  ? `Cubren ${formatRD(covered)} de ${formatRD(quoteTotal)}. Faltan ${formatRD(missing)}.`
                  : missing < -0.009
                    ? `Suman ${formatRD(covered)}, ${formatRD(-missing)} más que la factura.`
                    : `Cubren el total de la factura.`}
            </p>
          </div>
          <Link href="/cobros/guia" prefetch={false} className="shrink-0 text-sm font-semibold text-gold-dark">
            Guía
          </Link>
        </div>

        {checks.length > 0 ? (
          <ul className="space-y-2">
            {checks.map((c) => (
              <li key={`${c.id}-${c.updatedAt}`}>
                <CheckRow check={c} showInvoice={false} />
              </li>
            ))}
          </ul>
        ) : null}

        {canAdd && !adding ? (
          <Button type="button" variant="secondary" className="w-full" onClick={() => setAdding(true)}>
            Agregar cheque
          </Button>
        ) : null}
      </Card>

      {adding ? (
        <CheckForm quoteId={quoteId} onCancel={() => setAdding(false)} />
      ) : null}
    </div>
  );
}
