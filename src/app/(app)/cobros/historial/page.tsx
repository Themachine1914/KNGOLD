import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { listCheckAudit } from "@/lib/checks";
import { addDaysKey, fmtDate, todayKeyDO } from "@/lib/dates";
import { checkStatusLabel, collectionMethodLabel } from "@/lib/labels";
import { formatRD } from "@/lib/pricing";
import type {
  CheckAuditAction,
  CheckAuditEntry,
  CheckAuditSnapshot,
} from "@/lib/types";
import { Badge, Card, EmptyState } from "@/components/ui";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const ACTION: Record<CheckAuditAction, { label: string; tone: "gold" | "success" | "danger" | "neutral" }> = {
  CREADO: { label: "Registrado", tone: "success" },
  EDITADO: { label: "Corregido", tone: "gold" },
  ESTADO: { label: "Cambio de estado", tone: "neutral" },
  BORRADO: { label: "Borrado", tone: "danger" },
};

const FIELDS: { key: keyof CheckAuditSnapshot; label: string }[] = [
  { key: "amount", label: "Monto" },
  { key: "dueDate", label: "Fecha de cobro" },
  { key: "method", label: "Forma de cobro" },
  { key: "bank", label: "Banco" },
  { key: "checkNumber", label: "Número de cheque" },
  { key: "drawer", label: "Quién gira" },
  { key: "accountLast4", label: "Cuenta (últimos 4)" },
  { key: "status", label: "Estado" },
  { key: "notes", label: "Nota" },
];

function shortDay(key: string): string {
  if (!DAY.test(key)) return key;
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
}

/** Muestra el valor como se ve en la app: monto en RD$, fecha día/mes/año, estado en palabras. */
function pretty(field: keyof CheckAuditSnapshot, value: unknown): string {
  if (value == null || value === "" || value === "—") return "—";
  if (field === "amount") {
    const n = Number(value);
    return Number.isFinite(n) ? formatRD(n) : String(value);
  }
  if (field === "dueDate") return shortDay(String(value));
  if (field === "status") return checkStatusLabel(String(value));
  if (field === "method") {
    return collectionMethodLabel(value == null || value === "" || value === "—" ? null : String(value));
  }
  return String(value);
}

function SnapshotList({ data }: { data: CheckAuditSnapshot }) {
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {FIELDS.filter((f) => {
        if (data.method !== "EFECTIVO") return true;
        return f.key !== "bank" && f.key !== "checkNumber" && f.key !== "drawer" && f.key !== "accountLast4";
      }).map((f) => (
        <div key={f.key} className="contents">
          <dt className="text-muted">{f.label}</dt>
          <dd className="text-ink">{pretty(f.key, data[f.key])}</dd>
        </div>
      ))}
    </dl>
  );
}

function Entry({ e }: { e: CheckAuditEntry }) {
  const a = ACTION[e.action] ?? { label: e.action, tone: "neutral" as const };
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={a.tone}>{a.label}</Badge>
        <span className="text-xs text-muted">{fmtDate(e.at, "dd/MM/yyyy h:mm a")}</span>
      </div>
      <p className="mt-2 text-sm text-ink">
        {e.quoteId ? (
          <>
            <Link href={`/quotes/${e.quoteId}`} prefetch={false} className="font-semibold underline">
              Factura #{e.quoteNumber}
            </Link>{" "}
            · {e.customerName}
          </>
        ) : (
          <>
            <span className="font-semibold">{e.customerName}</span> · sin pedido
          </>
        )}
      </p>
      <p className="text-sm text-muted">Por {e.userName || "Usuario"}</p>

      {e.action === "CREADO" && e.after ? (
        <>
          <SnapshotList data={e.after} />
          {e.readByAi ? (
            <p className="mt-2 text-xs text-muted">Datos leídos de la foto con IA y revisados antes de guardar.</p>
          ) : null}
        </>
      ) : null}

      {e.action === "BORRADO" && e.before ? (
        <>
          <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted">Datos que tenía</p>
          <SnapshotList data={e.before} />
        </>
      ) : null}

      {(e.action === "EDITADO" || e.action === "ESTADO") && e.changes.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm">
          {e.changes.map((c) => (
            <li key={c.field}>
              <span className="text-muted">{c.label}:</span>{" "}
              <span className="text-ink line-through decoration-muted/60">{pretty(c.field, c.from)}</span>{" "}
              → <span className="font-semibold text-ink">{pretty(c.field, c.to)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

export default async function HistorialCobrosPage({
  searchParams,
}: {
  searchParams: Promise<{ desde?: string; hasta?: string }>;
}) {
  const session = await auth();
  if (!session?.user || !canManageChecks(session.user.role)) redirect("/dashboard");

  const sp = await searchParams;
  const today = todayKeyDO();
  let desde = sp.desde && DAY.test(sp.desde) ? sp.desde : addDaysKey(today, -30);
  let hasta = sp.hasta && DAY.test(sp.hasta) ? sp.hasta : today;
  if (desde > hasta) [desde, hasta] = [hasta, desde];

  const entries = await listCheckAudit({ from: desde, to: hasta, limit: 500 });

  return (
    <div>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Historial de cobros</h1>
          <p className="mt-1 text-sm text-muted">
            Quién registró, corrigió, cambió de estado o borró cada cheque o efectivo, y cuándo.
          </p>
        </div>
        <Link href="/cobros" prefetch={false} className="shrink-0 pt-1 text-sm font-semibold text-gold-dark">
          Volver
        </Link>
      </header>

      <form method="get" className="mb-4 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <label className="text-xs text-muted">
          Desde
          <input
            type="date"
            name="desde"
            defaultValue={desde}
            className="mt-1 block w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-ink"
          />
        </label>
        <label className="text-xs text-muted">
          Hasta
          <input
            type="date"
            name="hasta"
            defaultValue={hasta}
            className="mt-1 block w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-ink"
          />
        </label>
        <button type="submit" className="min-h-10 rounded-xl bg-ink px-4 text-sm font-semibold text-white">
          Ver
        </button>
      </form>

      {entries.length === 0 ? (
        <EmptyState title="Sin movimientos" body="No hay cambios de cobros en esas fechas." />
      ) : (
        <div className="space-y-3">
          {entries.map((e) => (
            <Entry key={e.id} e={e} />
          ))}
          {entries.length >= 500 ? (
            <p className="text-center text-xs text-muted">Se muestran los 500 más recientes. Acorta las fechas para ver más.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
