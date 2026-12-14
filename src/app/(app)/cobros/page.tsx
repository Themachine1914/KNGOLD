import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import {
  countsInProjection,
  listChecksInRange,
  listOverdueChecks,
  sumChecks,
} from "@/lib/checks";
import {
  addDaysKey,
  formatDayLong,
  formatMonthLong,
  formatWeekRange,
  mondayOf,
  shiftMonth,
  todayKeyDO,
} from "@/lib/dates";
import { formatRD, round2 } from "@/lib/pricing";
import type { CheckStatus, GuaranteeCheck } from "@/lib/types";
import { Card } from "@/components/ui";
import { CheckRow } from "@/components/check-row";

type Corte = "dia" | "semana" | "mes" | "rango";
type Estado = "todos" | "pendiente" | "cobrado" | "devuelto";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
/** Un rango libre no pasa de un año, para no leer la base entera. */
const MAX_RANGE_DAYS = 366;

function realDay(v: string | undefined): string | null {
  if (!v || !DAY.test(v)) return null;
  const [y, m, d] = v.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d
    ? v
    : null;
}

function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function shortDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

type View = {
  corte: Corte;
  estado: Estado;
  day: string;
  week: string;
  month: string;
  desde: string;
  hasta: string;
  today: string;
};

function resolveView(p: {
  corte?: string;
  estado?: string;
  day?: string;
  week?: string;
  month?: string;
  desde?: string;
  hasta?: string;
}): View {
  const today = todayKeyDO();
  const corte: Corte =
    p.corte === "dia" || p.corte === "mes" || p.corte === "rango" ? p.corte : "semana";
  const estado: Estado =
    p.estado === "pendiente" || p.estado === "cobrado" || p.estado === "devuelto"
      ? p.estado
      : "todos";
  const day = realDay(p.day) || today;
  const week = mondayOf(realDay(p.week) || today);
  const month = p.month && MONTH.test(p.month) && Number(p.month.slice(5)) <= 12 && Number(p.month.slice(5)) >= 1
    ? p.month
    : today.slice(0, 7);
  let desde = realDay(p.desde) || today;
  let hasta = realDay(p.hasta) || addDaysKey(today, 89);
  if (hasta < desde) [desde, hasta] = [hasta, desde];
  if (daysBetween(desde, hasta) > MAX_RANGE_DAYS) hasta = addDaysKey(desde, MAX_RANGE_DAYS);
  return { corte, estado, day, week, month, desde, hasta, today };
}

function href(view: View, patch: Partial<View> = {}): string {
  const v = { ...view, ...patch };
  const params = new URLSearchParams();
  if (v.corte !== "semana") params.set("corte", v.corte);
  if (v.estado !== "todos") params.set("estado", v.estado);
  if (v.corte === "dia" && v.day !== v.today) params.set("day", v.day);
  if (v.corte === "semana" && v.week !== mondayOf(v.today)) params.set("week", v.week);
  if (v.corte === "mes" && v.month !== v.today.slice(0, 7)) params.set("month", v.month);
  if (v.corte === "rango") {
    params.set("desde", v.desde);
    params.set("hasta", v.hasta);
  }
  const q = params.toString();
  return q ? `/cobros?${q}` : "/cobros";
}

/** `[inicio, fin)` del periodo elegido, en fechas `YYYY-MM-DD`. */
function rangeOf(view: View): { start: string; end: string; label: string; current: string | null } {
  if (view.corte === "dia") {
    return {
      start: view.day,
      end: addDaysKey(view.day, 1),
      label: formatDayLong(view.day),
      current: view.day === view.today ? "Hoy" : null,
    };
  }
  if (view.corte === "mes") {
    return {
      start: `${view.month}-01`,
      end: `${shiftMonth(view.month, 1)}-01`,
      label: formatMonthLong(view.month),
      current: view.month === view.today.slice(0, 7) ? "Este mes" : null,
    };
  }
  if (view.corte === "rango") {
    return {
      start: view.desde,
      end: addDaysKey(view.hasta, 1),
      label: `Del ${shortDay(view.desde)} al ${shortDay(view.hasta)}`,
      current: null,
    };
  }
  return {
    start: view.week,
    end: addDaysKey(view.week, 7),
    label: formatWeekRange(view.week),
    current: view.week === mondayOf(view.today) ? "Esta semana" : null,
  };
}

const ESTADO_TO_STATUS: Record<Exclude<Estado, "todos">, CheckStatus> = {
  pendiente: "PENDIENTE",
  cobrado: "COBRADO",
  devuelto: "DEVUELTO",
};

function Pill({ href, label, selected }: { href: string; label: string; selected: boolean }) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={selected ? "page" : undefined}
      className={`flex min-h-11 items-center justify-center rounded-full px-2 text-sm font-semibold ${
        selected ? "bg-ink text-white" : "bg-white text-muted ring-1 ring-border"
      }`}
    >
      {label}
    </Link>
  );
}

function StatusTile({
  href,
  label,
  amount,
  selected,
  tone,
}: {
  href: string;
  label: string;
  amount: number;
  selected: boolean;
  tone: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={selected ? "page" : undefined}
      className={`flex min-h-[64px] flex-col items-center justify-center rounded-2xl px-1.5 py-2 text-center ${
        selected ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-border"
      }`}
    >
      <span className={`text-[11px] font-semibold ${selected ? "text-white/80" : tone}`}>{label}</span>
      <span className="mt-1 text-[13px] font-semibold tabular-nums">{formatRD(amount)}</span>
    </Link>
  );
}

function Step({ href, label, aria }: { href: string; label: string; aria: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label={aria}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-xl font-semibold text-ink"
    >
      {label}
    </Link>
  );
}

export default async function CobrosPage({
  searchParams,
}: {
  searchParams: Promise<{
    corte?: string;
    estado?: string;
    day?: string;
    week?: string;
    month?: string;
    desde?: string;
    hasta?: string;
  }>;
}) {
  const session = await auth();
  if (!canManageChecks(session!.user.role)) redirect("/dashboard");

  const view = resolveView(await searchParams);
  const range = rangeOf(view);

  const [inRange, overdue] = await Promise.all([
    listChecksInRange(range.start, range.end),
    listOverdueChecks(view.today),
  ]);
  const totals = sumChecks(inRange);
  const shown =
    view.estado === "todos"
      ? inRange
      : inRange.filter((c) => c.status === ESTADO_TO_STATUS[view.estado as Exclude<Estado, "todos">]);
  const shownTotal = round2(
    shown.filter(countsInProjection).reduce((s, c) => s + c.amount, 0)
  );
  const customers = new Set(shown.filter(countsInProjection).map((c) => c.customerId)).size;
  const overdueTotal = round2(overdue.reduce((s, c) => s + c.amount, 0));

  const byDay = new Map<string, GuaranteeCheck[]>();
  for (const c of shown) {
    const list = byDay.get(c.dueDate) || [];
    list.push(c);
    byDay.set(c.dueDate, list);
  }

  const prev =
    view.corte === "dia"
      ? href(view, { day: addDaysKey(view.day, -1) })
      : view.corte === "mes"
        ? href(view, { month: shiftMonth(view.month, -1) })
        : href(view, { week: addDaysKey(view.week, -7) });
  const next =
    view.corte === "dia"
      ? href(view, { day: addDaysKey(view.day, 1) })
      : view.corte === "mes"
        ? href(view, { month: shiftMonth(view.month, 1) })
        : href(view, { week: addDaysKey(view.week, 7) });

  const estadoLabel =
    view.estado === "pendiente"
      ? "por cobrar"
      : view.estado === "cobrado"
        ? "cobrados"
        : view.estado === "devuelto"
          ? "devueltos"
          : "";

  return (
    <div>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Cobros por cheque</h1>
          <p className="mt-1 text-sm text-muted">
            Lo que entra según la fecha de cada cheque de garantía.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 pt-1 text-sm font-semibold text-gold-dark">
          <Link href="/cobros/guia" prefetch={false}>
            ¿Cómo se usa?
          </Link>
          <Link href="/cobros/historial" prefetch={false}>
            Historial
          </Link>
        </div>
      </header>

      <Link
        href="/cobros/nuevo"
        prefetch={false}
        className="mb-4 flex min-h-12 w-full items-center justify-center rounded-xl bg-gold px-4 text-sm font-semibold text-ink"
      >
        Agregar cheque
      </Link>

      {overdue.length > 0 ? (
        <Card className="mb-4 border-warn/40 bg-warn/5">
          <p className="font-semibold text-ink">
            {overdue.length} cheque{overdue.length === 1 ? "" : "s"} vencido{overdue.length === 1 ? "" : "s"} sin
            marcar · {formatRD(overdueTotal)}
          </p>
          <p className="mt-1 text-sm text-muted">
            Ya pasó su fecha. Márcalos cobrados o devueltos para que la proyección quede al día.
          </p>
          <ul className="mt-3 space-y-2">
            {overdue.slice(0, 10).map((c) => (
              <li key={`${c.id}-${c.updatedAt}`}>
                <CheckRow check={c} showDate overdue />
              </li>
            ))}
          </ul>
          {overdue.length > 10 ? (
            <Link
              href={href(view, {
                corte: "rango",
                estado: "pendiente",
                desde: overdue[0].dueDate,
                hasta: addDaysKey(view.today, -1),
              })}
              prefetch={false}
              className="mt-2 inline-block text-sm font-semibold text-gold-dark"
            >
              Ver los {overdue.length}
            </Link>
          ) : null}
        </Card>
      ) : null}

      <div className="mb-3 grid grid-cols-4 gap-2" role="tablist" aria-label="Periodo">
        <Pill href={href(view, { corte: "dia" })} label="Día" selected={view.corte === "dia"} />
        <Pill href={href(view, { corte: "semana" })} label="Semana" selected={view.corte === "semana"} />
        <Pill href={href(view, { corte: "mes" })} label="Mes" selected={view.corte === "mes"} />
        <Pill href={href(view, { corte: "rango" })} label="Rango" selected={view.corte === "rango"} />
      </div>

      {view.corte === "rango" ? (
        <form action="/cobros" method="get" className="mb-3 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <input type="hidden" name="corte" value="rango" />
          {view.estado !== "todos" ? <input type="hidden" name="estado" value={view.estado} /> : null}
          <label className="text-xs font-medium text-muted">
            Desde
            <input
              type="date"
              name="desde"
              defaultValue={view.desde}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-white px-2 text-sm text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Hasta
            <input
              type="date"
              name="hasta"
              defaultValue={view.hasta}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-white px-2 text-sm text-ink"
            />
          </label>
          <button type="submit" className="min-h-11 rounded-xl bg-ink px-4 text-sm font-semibold text-white">
            Ver
          </button>
        </form>
      ) : null}

      <div className="mb-4 grid grid-cols-3 gap-2" role="tablist" aria-label="Estado">
        <StatusTile
          href={href(view, { estado: view.estado === "pendiente" ? "todos" : "pendiente" })}
          label="Por cobrar"
          amount={totals.pending}
          selected={view.estado === "pendiente"}
          tone="text-gold-dark"
        />
        <StatusTile
          href={href(view, { estado: view.estado === "cobrado" ? "todos" : "cobrado" })}
          label="Cobrado"
          amount={totals.collected}
          selected={view.estado === "cobrado"}
          tone="text-success"
        />
        <StatusTile
          href={href(view, { estado: view.estado === "devuelto" ? "todos" : "devuelto" })}
          label="Devuelto"
          amount={totals.bounced}
          selected={view.estado === "devuelto"}
          tone="text-danger"
        />
      </div>

      <Card>
        {view.corte !== "rango" ? (
          <div className="mb-4 flex items-center gap-2">
            <Step href={prev} label="‹" aria="Periodo anterior" />
            <div className="min-w-0 flex-1 text-center">
              <p className="text-sm font-semibold text-ink first-letter:uppercase">{range.label}</p>
              {range.current ? <p className="text-xs text-gold-dark">{range.current}</p> : null}
            </div>
            <Step href={next} label="›" aria="Periodo siguiente" />
          </div>
        ) : (
          <p className="mb-3 text-center text-sm font-semibold text-ink">{range.label}</p>
        )}

        <p className="text-3xl font-semibold tabular-nums tracking-tight text-ink">{formatRD(shownTotal)}</p>
        <p className="mt-1 text-sm text-muted">
          {shown.length === 0
            ? `No hay cheques ${estadoLabel || ""} en este periodo.`.replace("  ", " ")
            : `${shown.length} cheque${shown.length === 1 ? "" : "s"}${estadoLabel ? ` ${estadoLabel}` : ""} · ${customers} cliente${customers === 1 ? "" : "s"}`}
        </p>

        {byDay.size > 0 ? (
          <div className="mt-4 space-y-4 border-t border-border pt-3">
            {[...byDay.entries()].map(([dayKey, list]) => {
              const dayTotal = round2(
                list.filter(countsInProjection).reduce((s, c) => s + c.amount, 0)
              );
              return (
                <section key={dayKey}>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold text-ink first-letter:uppercase">
                      {formatDayLong(dayKey)}
                      {dayKey === view.today ? <span className="ml-1 text-gold-dark">· hoy</span> : null}
                    </h2>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">{formatRD(dayTotal)}</p>
                  </div>
                  <ul className="space-y-2">
                    {list.map((c) => (
                      <li key={`${c.id}-${c.updatedAt}`}>
                        <CheckRow
                          check={c}
                          overdue={c.status === "PENDIENTE" && c.dueDate < view.today && countsInProjection(c)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
