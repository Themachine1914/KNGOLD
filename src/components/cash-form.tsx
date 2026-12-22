"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, postJson } from "@/lib/client-fetch";
import { formatRD } from "@/lib/pricing";
import { quoteStatusLabel } from "@/lib/labels";
import { Button, Card, Input, Label } from "./ui";
import type { QuoteOption } from "./check-form";

export type CashFormValues = {
  amount: string;
  dueDate: string;
  notes: string;
  customerName: string;
};

function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Registrar o corregir un cobro en efectivo.
 *
 * El efectivo ya se recibió: no hay foto, banco ni fecha futura. El pedido
 * es opcional; lo habitual es guardar solo el cliente.
 */
export function CashForm({
  quoteId: fixedQuoteId,
  quotes,
  cashId,
  initial,
  today,
  freeCustomer = false,
  onDone,
  onCancel,
}: {
  quoteId?: string;
  quotes?: QuoteOption[];
  cashId?: string;
  initial?: Partial<CashFormValues>;
  /** Hoy en RD, para no dejar una fecha futura. */
  today: string;
  freeCustomer?: boolean;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const editing = Boolean(cashId);
  const [values, setValues] = useState<CashFormValues>({
    amount: "",
    dueDate: today,
    notes: "",
    customerName: "",
    ...initial,
  });
  const [pickedQuote, setPickedQuote] = useState<string>(fixedQuoteId || "");
  const [quoteFilter, setQuoteFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const quoteMatches = useMemo(() => {
    if (!quotes) return [];
    const q = normalize(quoteFilter.trim()).replace(/^#/, "");
    const list = q
      ? quotes.filter(
          (o) => String(o.number).includes(q) || normalize(o.customerName).includes(q)
        )
      : quotes;
    return list.slice(0, 8);
  }, [quotes, quoteFilter]);
  const selectedQuote = quotes?.find((q) => q.id === pickedQuote);
  const showCustomer = editing ? freeCustomer : !fixedQuoteId && !pickedQuote;

  function set<K extends keyof CashFormValues>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function resetForNext() {
    setValues({ amount: "", dueDate: today, notes: "", customerName: "" });
    setError("");
  }

  async function save() {
    setError("");
    const amount = Number(values.amount.replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Escribe el monto del efectivo.");
      return;
    }
    if (!values.dueDate) {
      setError("Escribe la fecha en que se recibió.");
      return;
    }
    if (values.dueDate > today) {
      setError("El efectivo se registra el día en que se recibió. No se deja para una fecha futura.");
      return;
    }
    if (!editing && !pickedQuote && !values.customerName.trim()) {
      setError("Escribe el cliente, o elige el pedido si quieres enlazarlo.");
      return;
    }

    const body = {
      amount,
      dueDate: values.dueDate,
      notes: values.notes,
      customerName: showCustomer ? values.customerName : "",
    };
    setLoading(true);
    try {
      if (editing) {
        await postJson(`/api/cash/${cashId}`, body);
        router.refresh();
        onDone?.();
        return;
      }
      await postJson("/api/cash", { ...body, quoteId: pickedQuote || undefined });
      setSaved(`Efectivo de ${formatRD(amount)} guardado.`);
      resetForNext();
      router.refresh();
    } catch (e) {
      const msg = errorMessage(e);
      if (msg) setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold text-ink">{editing ? "Corregir efectivo" : "Agregar efectivo"}</p>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="text-sm font-semibold text-muted">
            Cerrar
          </button>
        ) : null}
      </div>

      {saved ? (
        <p className="rounded-xl bg-success/10 px-3 py-2 text-sm text-success">
          {saved} Puedes agregar el siguiente.
        </p>
      ) : null}

      {!editing && quotes && !fixedQuoteId ? (
        <div>
          <Label htmlFor="cash-quote">Pedido (opcional)</Label>
          {selectedQuote ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-background px-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">
                  #{selectedQuote.number} · {selectedQuote.customerName}
                </p>
                <p className="text-xs text-muted">
                  {quoteStatusLabel(selectedQuote.status)} · {formatRD(selectedQuote.total)}
                </p>
              </div>
              <button
                type="button"
                className="shrink-0 text-sm font-semibold text-gold-dark"
                onClick={() => setPickedQuote("")}
              >
                Cambiar
              </button>
            </div>
          ) : (
            <>
              <Input
                id="cash-quote"
                placeholder="Número de pedido o cliente"
                value={quoteFilter}
                onChange={(e) => setQuoteFilter(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted">
                Lo habitual es guardar el efectivo sin pedido; solo escribe el cliente.
              </p>
              <ul className="mt-2 space-y-1">
                {quoteMatches.map((q) => (
                  <li key={q.id}>
                    <button
                      type="button"
                      onClick={() => setPickedQuote(q.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl bg-background px-3 py-2 text-left"
                    >
                      <span className="min-w-0 truncate text-sm font-semibold text-ink">
                        #{q.number} · {q.customerName}
                      </span>
                      <span className="shrink-0 text-xs text-muted">
                        {quoteStatusLabel(q.status)} · {formatRD(q.total)}
                      </span>
                    </button>
                  </li>
                ))}
                {quoteMatches.length === 0 ? (
                  <li className="text-sm text-muted">No hay pedidos que coincidan.</li>
                ) : null}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {showCustomer ? (
        <div>
          <Label htmlFor="cash-customer">Cliente</Label>
          <Input
            id="cash-customer"
            value={values.customerName}
            placeholder="Nombre del cliente"
            onChange={(e) => set("customerName", e.target.value)}
          />
          <p className="mt-1 text-xs text-muted">Este efectivo va sin pedido.</p>
        </div>
      ) : null}

      <div>
        <Label htmlFor="cash-amount">Monto (RD$)</Label>
        <Input
          id="cash-amount"
          inputMode="decimal"
          placeholder="0.00"
          value={values.amount}
          onChange={(e) => set("amount", e.target.value)}
        />
      </div>

      <div>
        <Label htmlFor="cash-date">Fecha en que se recibió</Label>
        <Input
          id="cash-date"
          type="date"
          max={today}
          value={values.dueDate}
          onChange={(e) => set("dueDate", e.target.value)}
        />
        <p className="mt-1 text-xs text-muted">
          Normalmente es un lunes, pero se pone el día real. No se deja a futuro.
        </p>
      </div>

      <div>
        <Label htmlFor="cash-notes">Nota (opcional)</Label>
        <Input
          id="cash-notes"
          value={values.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </div>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <Button type="button" variant="gold" className="w-full" loading={loading} onClick={save}>
        {editing ? "Guardar cambios" : "Guardar efectivo"}
      </Button>
      {!editing ? (
        <Button type="button" variant="ghost" className="w-full" disabled={loading} onClick={resetForNext}>
          Descartar y empezar de nuevo
        </Button>
      ) : null}
    </Card>
  );
}
