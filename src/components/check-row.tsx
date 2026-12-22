"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, postJson } from "@/lib/client-fetch";
import { formatRD } from "@/lib/pricing";
import { checkStatusLabel, checkStatusTone } from "@/lib/labels";
import type { CheckStatus, GuaranteeCheck } from "@/lib/types";
import { Badge } from "./ui";
import { CheckForm } from "./check-form";
import { CashForm } from "./cash-form";

function shortDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return key;
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

/**
 * Un cobro en una lista: cheque o efectivo. El cheque se puede marcar
 * cobrado o devuelto; el efectivo ya queda cobrado al registrarlo.
 */
export function CheckRow({
  check,
  showInvoice = true,
  showDate = false,
  overdue = false,
  today,
}: {
  check: GuaranteeCheck;
  showInvoice?: boolean;
  showDate?: boolean;
  overdue?: boolean;
  /** Hoy en RD. Hace falta para corregir un cobro en efectivo. */
  today?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const annulled = check.quoteStatus === "CANCELLED" || check.quoteStatus === "EXPIRED";
  const cash = check.method === "EFECTIVO";

  async function run(url: string, body?: unknown) {
    setError("");
    setLoading(true);
    try {
      await postJson(url, body);
      setConfirmDelete(false);
      router.refresh();
    } catch (e) {
      const msg = errorMessage(e);
      if (msg) setError(msg);
    } finally {
      setLoading(false);
    }
  }

  function setStatus(status: CheckStatus) {
    return run(`/api/checks/${check.id}/status`, { status });
  }

  if (editing) {
    if (cash) {
      return (
        <CashForm
          cashId={check.id}
          today={today || check.dueDate}
          initial={{
            amount: String(check.amount),
            dueDate: check.dueDate,
            notes: check.notes || "",
            customerName: check.customerName || "",
          }}
          freeCustomer={!check.quoteId}
          onDone={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      );
    }
    return (
      <CheckForm
        checkId={check.id}
        initial={{
          amount: String(check.amount),
          dueDate: check.dueDate,
          bank: check.bank || "",
          checkNumber: check.checkNumber || "",
          drawer: check.drawer || "",
          accountLast4: check.accountLast4 || "",
          notes: check.notes || "",
          customerName: check.customerName || "",
        }}
        freeCustomer={!check.quoteId}
        onDone={() => setEditing(false)}
        onCancel={() => setEditing(false)}
      />
    );
  }

  const details = cash
    ? "Efectivo"
    : [
        check.bank,
        check.checkNumber ? `Cheque ${check.checkNumber}` : null,
        check.accountLast4 ? `Cta. …${check.accountLast4}` : null,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <div className={`rounded-xl px-3 py-3 ${overdue ? "bg-warn/10" : "bg-background"}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">
            {showInvoice
              ? `${check.customerName}${check.quoteNumber ? ` · #${check.quoteNumber}` : " · sin pedido"}`
              : `Cobro ${shortDate(check.dueDate)}`}
          </p>
          <p className="truncate text-sm text-muted">
            {showDate && showInvoice ? `${shortDate(check.dueDate)} · ` : ""}
            {details || (cash ? "Efectivo" : "Sin datos del banco")}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular-nums text-ink">{formatRD(check.amount)}</p>
          <Badge tone={annulled ? "danger" : checkStatusTone(check.status)} className="mt-1 !px-2 !py-0.5 !text-[11px]">
            {annulled ? "Factura anulada" : overdue ? "Vencido" : checkStatusLabel(check.status)}
          </Badge>
        </div>
      </button>

      {open ? (
        <div className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
          {check.drawer ? (
            <p>
              <span className="text-muted">Gira:</span> {check.drawer}
            </p>
          ) : null}
          {check.notes ? (
            <p>
              <span className="text-muted">Nota:</span> {check.notes}
            </p>
          ) : null}
          {annulled ? (
            <p className="text-danger">
              La factura de este cobro se anuló, por eso no cuenta en los totales.
            </p>
          ) : null}
          {showInvoice && check.quoteId ? (
            <Link
              href={`/quotes/${check.quoteId}`}
              prefetch={false}
              className="inline-block font-semibold text-gold-dark"
            >
              Ver factura #{check.quoteNumber}
            </Link>
          ) : null}

          <div className="grid grid-cols-2 gap-2 pt-1">
            {!cash && check.status !== "COBRADO" ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => setStatus("COBRADO")}
                className="min-h-11 rounded-xl bg-success px-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                Marcar cobrado
              </button>
            ) : null}
            {!cash && check.status !== "DEVUELTO" ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => setStatus("DEVUELTO")}
                className="min-h-11 rounded-xl bg-white px-3 text-sm font-semibold text-danger ring-1 ring-border disabled:opacity-50"
              >
                Marcar devuelto
              </button>
            ) : null}
            {!cash && check.status !== "PENDIENTE" ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => setStatus("PENDIENTE")}
                className="min-h-11 rounded-xl bg-white px-3 text-sm font-semibold text-ink ring-1 ring-border disabled:opacity-50"
              >
                Volver a por cobrar
              </button>
            ) : null}
            <button
              type="button"
              disabled={loading}
              onClick={() => setEditing(true)}
              className="min-h-11 rounded-xl bg-white px-3 text-sm font-semibold text-ink ring-1 ring-border disabled:opacity-50"
            >
              Corregir datos
            </button>
          </div>

          {confirmDelete ? (
            <div className="rounded-xl bg-danger/5 p-3">
              <p className="font-semibold text-ink">{cash ? "¿Borrar este efectivo?" : "¿Borrar este cheque?"}</p>
              <p className="text-muted">
                Sale de la proyección. Úsalo solo si se registró por error.
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => run(`/api/checks/${check.id}/delete`)}
                  className="min-h-11 rounded-xl bg-danger px-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Sí, borrar
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-11 rounded-xl bg-white px-3 text-sm font-semibold text-ink ring-1 ring-border"
                >
                  No
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="text-xs font-semibold text-muted"
            >
              {cash ? "Borrar efectivo" : "Borrar cheque"}
            </button>
          )}

          {error ? <p className="text-danger">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
