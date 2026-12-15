"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { compressImageFile } from "@/lib/compress-image";
import { errorMessage, postJson, SessionExpiredError } from "@/lib/client-fetch";
import { formatRD } from "@/lib/pricing";
import { quoteStatusLabel } from "@/lib/labels";
import type { CheckField, CheckReading } from "@/lib/check-reader";
import { Button, Card, Input, Label } from "./ui";

export type QuoteOption = {
  id: string;
  number: number;
  customerName: string;
  total: number;
  status: string;
};

export type CheckFormValues = {
  amount: string;
  dueDate: string;
  bank: string;
  checkNumber: string;
  drawer: string;
  accountLast4: string;
  notes: string;
  /** Cliente escrito a mano, cuando el cheque va sin pedido. */
  customerName: string;
};

const EMPTY: CheckFormValues = {
  amount: "",
  dueDate: "",
  bank: "",
  checkNumber: "",
  drawer: "",
  accountLast4: "",
  notes: "",
  customerName: "",
};

const BANKS = [
  "Banreservas",
  "Banco Popular",
  "Banco BHD",
  "Scotiabank",
  "Banco Santa Cruz",
  "Banco Promerica",
  "Banco Caribe",
  "Banco Vimenca",
  "Banco BDI",
  "Banco Lafise",
  "Banco Ademi",
  "Banco López de Haro",
  "Asociación Popular (APAP)",
  "Asociación Cibao",
  "Citibank",
];

const DO_TZ = "America/Santo_Domingo";

/** "viernes 5 de marzo de 2027": así no se confunde día con mes. */
function longDate(key: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return "";
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 16));
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-DO", {
    timeZone: DO_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function looksLikeKnGold(payee: string): boolean {
  const n = normalize(payee).replace(/[^a-z0-9]/g, "");
  return n.includes("kn") || n.includes("gold");
}

function Field({
  id,
  label,
  uncertain,
  onConfirm,
  hint,
  children,
}: {
  id: string;
  label: string;
  uncertain: boolean;
  onConfirm: () => void;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={
        uncertain ? "rounded-xl bg-warn/10 p-2 ring-1 ring-warn/40" : undefined
      }
    >
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="mt-1 text-xs text-muted first-letter:uppercase">{hint}</p> : null}
      {uncertain ? (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-warn">Confírmalo con la foto o corrígelo.</p>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-9 shrink-0 rounded-lg bg-white px-3 text-xs font-semibold text-ink ring-1 ring-border"
          >
            Está bien
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Registrar o corregir un cheque de garantía.
 *
 * Con foto: la IA sugiere los datos, la foto queda a la vista mientras se
 * revisan, y lo dudoso se marca en amarillo hasta que alguien lo confirme o lo
 * corrija. La foto no se guarda: solo vive en este navegador mientras se revisa.
 */
export function CheckForm({
  quoteId: fixedQuoteId,
  quotes,
  checkId,
  initial,
  freeCustomer = false,
  onDone,
  onCancel,
}: {
  /** Factura fija (desde el detalle del pedido). */
  quoteId?: string;
  /** Facturas para escoger (desde Cobros). */
  quotes?: QuoteOption[];
  /** Si viene, se corrige ese cheque en lugar de crear uno. */
  checkId?: string;
  initial?: Partial<CheckFormValues>;
  /** Al corregir: el cheque no tiene pedido, así que el cliente se puede editar. */
  freeCustomer?: boolean;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const editing = Boolean(checkId);
  const inputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<"foto" | "revisar">(editing ? "revisar" : "foto");
  const [values, setValues] = useState<CheckFormValues>({ ...EMPTY, ...initial });
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [reading, setReading] = useState<CheckReading | null>(null);
  const [pending, setPending] = useState<Set<CheckField>>(new Set());
  const [readByAi, setReadByAi] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Aviso fijo cuando la IA no pudo leer la foto, para que no parezca que
  // simplemente dejó todo en blanco. La foto comprimida se guarda para reintentar.
  const [readError, setReadError] = useState("");
  const lastPhotoRef = useRef<File | null>(null);
  const [saved, setSaved] = useState("");

  const [pickedQuote, setPickedQuote] = useState<string>(fixedQuoteId || "");
  const [quoteFilter, setQuoteFilter] = useState("");

  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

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
  // Sin pedido, el cliente se escribe a mano.
  const showCustomer = editing ? freeCustomer : !fixedQuoteId && !pickedQuote;

  function set<K extends keyof CheckFormValues>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    // Corregir un dato también lo da por confirmado.
    const field = key as CheckField;
    if (pending.has(field)) {
      setPending((p) => {
        const next = new Set(p);
        next.delete(field);
        return next;
      });
    }
  }

  function confirm(field: CheckField) {
    setPending((p) => {
      const next = new Set(p);
      next.delete(field);
      return next;
    });
  }

  function resetForNext() {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(null);
    setReading(null);
    setPending(new Set());
    setReadByAi(false);
    setValues({ ...EMPTY });
    setError("");
    setReadError("");
    lastPhotoRef.current = null;
    setStep("foto");
  }

  async function onPhoto(file: File | null) {
    if (!file) return;
    let compressed: File;
    try {
      compressed = await compressImageFile(file, { maxSide: 1800, quality: 0.85 });
    } catch {
      setError("No se pudo abrir la foto. Prueba otra.");
      return;
    }
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(URL.createObjectURL(compressed));
    lastPhotoRef.current = compressed;
    await readPhoto(compressed);
  }

  async function readPhoto(compressed: File) {
    setError("");
    setReadError("");
    setSaved("");
    setLoading(true);
    try {

      const form = new FormData();
      form.set("photo", compressed);
      const res = await fetch("/api/checks/read", { method: "POST", body: form });
      if (res.status === 401 || res.redirected) {
        const destino = window.location.pathname + window.location.search;
        window.location.href = `/login?callbackUrl=${encodeURIComponent(destino)}`;
        throw new SessionExpiredError();
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.reading) {
        // Sin lectura igual se puede escribir a mano mirando la foto.
        setReadError(data?.error || "No se pudo leer el cheque.");
        setReading(null);
        setPending(new Set());
        setReadByAi(false);
        setStep("revisar");
        return;
      }
      const r = data.reading as CheckReading;
      setReading(r);
      setReadByAi(true);
      setValues((v) => ({
        ...v,
        amount: r.amount != null ? String(r.amount) : "",
        dueDate: r.dueDate || "",
        bank: r.bank || "",
        checkNumber: r.checkNumber || "",
        drawer: r.drawer || "",
        accountLast4: r.accountLast4 || "",
      }));
      setPending(new Set(r.uncertain.filter((f) => f !== "payee")));
      if (!r.legible) {
        setError("La foto no se ve como un cheque legible. Revisa todo con cuidado o toma otra.");
      }
      setStep("revisar");
    } catch (e) {
      const msg = errorMessage(e);
      if (msg) {
        setReadError(msg);
        setStep("revisar");
      }
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function save() {
    setError("");
    const amount = Number(values.amount.replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Escribe el monto del cheque.");
      return;
    }
    if (!values.dueDate) {
      setError("Escribe la fecha de cobro.");
      return;
    }
    if (!editing && !pickedQuote && !values.customerName.trim() && !values.drawer.trim()) {
      setError("Escribe el cliente, o elige el pedido si quieres enlazarlo.");
      return;
    }
    if (pending.size > 0) {
      setError("Hay datos en amarillo sin confirmar. Revísalos con la foto.");
      return;
    }

    const body = {
      amount,
      dueDate: values.dueDate,
      bank: values.bank,
      checkNumber: values.checkNumber,
      drawer: values.drawer,
      accountLast4: values.accountLast4,
      notes: values.notes,
      customerName: showCustomer ? values.customerName : "",
    };
    setLoading(true);
    try {
      if (editing) {
        await postJson(`/api/checks/${checkId}`, body);
        router.refresh();
        onDone?.();
        return;
      }
      await postJson("/api/checks", { ...body, quoteId: pickedQuote || undefined, readByAi });
      setSaved(`Cheque de ${formatRD(amount)} guardado para el ${longDate(values.dueDate)}.`);
      resetForNext();
      router.refresh();
    } catch (e) {
      const msg = errorMessage(e);
      if (msg) setError(msg);
    } finally {
      setLoading(false);
    }
  }

  const payeeWarning =
    reading?.payee && !looksLikeKnGold(reading.payee)
      ? `El cheque dice "a la orden de ${reading.payee}". Revisa que sea a nombre de KN Gold.`
      : "";
  const amountNumber = Number(values.amount.replace(/,/g, ""));

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold text-ink">{editing ? "Corregir cheque" : "Agregar cheque"}</p>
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
          <Label htmlFor="check-quote">Pedido (opcional)</Label>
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
                id="check-quote"
                placeholder="Número de pedido o cliente"
                value={quoteFilter}
                onChange={(e) => setQuoteFilter(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted">
                Puedes guardar el cheque sin pedido; solo escribe el cliente más abajo.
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

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => onPhoto(e.target.files?.[0] ?? null)}
      />

      {step === "foto" ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">
            Toma la foto del cheque de frente, con buena luz y que se vea completo. La IA
            llena los datos y tú los revisas antes de guardar.
          </p>
          <Button
            type="button"
            variant="gold"
            className="w-full"
            loading={loading}
            onClick={() => inputRef.current?.click()}
          >
            {loading ? "Leyendo el cheque…" : "Tomar o subir foto del cheque"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            disabled={loading}
            onClick={() => {
              setSaved("");
              setStep("revisar");
            }}
          >
            Escribir los datos a mano
          </Button>
        </div>
      ) : null}

      {step === "revisar" ? (
        <div className="space-y-3">
          {photoUrl ? (
            <div className="sticky top-14 z-10 -mx-1 rounded-xl bg-card px-1 pb-1">
              <button
                type="button"
                onClick={() => setPhotoOpen((o) => !o)}
                className="block w-full overflow-hidden rounded-xl ring-1 ring-border"
                aria-label={photoOpen ? "Achicar la foto" : "Ampliar la foto"}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoUrl}
                  alt="Foto del cheque"
                  className={`w-full bg-background object-contain ${photoOpen ? "max-h-[70vh]" : "max-h-44"}`}
                />
              </button>
              <p className="mt-1 text-center text-[11px] text-muted">
                {photoOpen ? "Toca para achicar" : "Toca la foto para ampliarla"} · no se guarda
              </p>
            </div>
          ) : null}

          {readError ? (
            <div className="space-y-2 rounded-xl bg-danger/10 px-3 py-2 text-sm text-ink">
              <p>
                <strong>No se pudo leer el cheque.</strong> {readError} Puedes intentarlo de
                nuevo o escribir los datos mirando la foto.
              </p>
              {lastPhotoRef.current ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  loading={loading}
                  onClick={() => lastPhotoRef.current && readPhoto(lastPhotoRef.current)}
                >
                  Leer de nuevo
                </Button>
              ) : null}
            </div>
          ) : null}

          {reading && pending.size > 0 ? (
            <p className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">
              Lo marcado en amarillo no se leyó con seguridad. Compáralo con la foto y toca
              “Está bien” o corrígelo.
              {reading.doubts ? <span className="mt-1 block text-muted">{reading.doubts}</span> : null}
            </p>
          ) : null}

          {payeeWarning ? (
            <p className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">{payeeWarning}</p>
          ) : null}

          <Field
            id="check-date"
            label="Fecha de cobro (la del cheque)"
            uncertain={pending.has("dueDate")}
            onConfirm={() => confirm("dueDate")}
            hint={values.dueDate ? `Se cobra el ${longDate(values.dueDate)}` : undefined}
          >
            <Input
              id="check-date"
              type="date"
              value={values.dueDate}
              onChange={(e) => set("dueDate", e.target.value)}
            />
          </Field>

          <Field
            id="check-amount"
            label="Monto (RD$)"
            uncertain={pending.has("amount")}
            onConfirm={() => confirm("amount")}
            hint={[
              Number.isFinite(amountNumber) && amountNumber > 0 ? formatRD(amountNumber) : "",
              reading?.amountWords ? `En letras: ${reading.amountWords}` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <Input
              id="check-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={values.amount}
              onChange={(e) => set("amount", e.target.value)}
            />
          </Field>

          <Field
            id="check-bank"
            label="Banco"
            uncertain={pending.has("bank")}
            onConfirm={() => confirm("bank")}
          >
            <Input
              id="check-bank"
              list="check-banks"
              value={values.bank}
              onChange={(e) => set("bank", e.target.value)}
            />
            <datalist id="check-banks">
              {BANKS.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>

          <Field
            id="check-number"
            label="Número de cheque"
            uncertain={pending.has("checkNumber")}
            onConfirm={() => confirm("checkNumber")}
          >
            <Input
              id="check-number"
              inputMode="numeric"
              value={values.checkNumber}
              onChange={(e) => set("checkNumber", e.target.value)}
            />
          </Field>

          <Field
            id="check-drawer"
            label="Quién gira el cheque"
            uncertain={pending.has("drawer")}
            onConfirm={() => confirm("drawer")}
          >
            <Input
              id="check-drawer"
              value={values.drawer}
              onChange={(e) => set("drawer", e.target.value)}
            />
          </Field>

          {showCustomer ? (
            <div>
              <Label htmlFor="check-customer">Cliente</Label>
              <Input
                id="check-customer"
                value={values.customerName}
                placeholder={values.drawer ? `Si lo dejas vacío: ${values.drawer}` : "Nombre del cliente"}
                onChange={(e) => set("customerName", e.target.value)}
              />
              <p className="mt-1 text-xs text-muted">Este cheque va sin pedido.</p>
            </div>
          ) : null}

          <Field
            id="check-last4"
            label="Cuenta: solo los últimos 4 dígitos"
            uncertain={pending.has("accountLast4")}
            onConfirm={() => confirm("accountLast4")}
          >
            <Input
              id="check-last4"
              inputMode="numeric"
              maxLength={4}
              value={values.accountLast4}
              onChange={(e) => set("accountLast4", e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </Field>

          <div>
            <Label htmlFor="check-notes">Nota (opcional)</Label>
            <Input
              id="check-notes"
              value={values.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>

          {error ? <p className="text-sm text-danger">{error}</p> : null}

          <Button
            type="button"
            variant="gold"
            className="w-full"
            loading={loading}
            disabled={pending.size > 0}
            onClick={save}
          >
            {pending.size > 0
              ? `Confirma ${pending.size} dato${pending.size === 1 ? "" : "s"} en amarillo`
              : editing
                ? "Guardar cambios"
                : "Aprobar y guardar cheque"}
          </Button>
          {!editing ? (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              disabled={loading}
              onClick={resetForNext}
            >
              Descartar y empezar de nuevo
            </Button>
          ) : null}
        </div>
      ) : null}

      {step === "foto" && error ? <p className="text-sm text-danger">{error}</p> : null}
    </Card>
  );
}
