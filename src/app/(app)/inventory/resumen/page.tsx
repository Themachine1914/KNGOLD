import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isOpsManager } from "@/lib/roles";
import {
  getInvoicedSales,
  getTransitReservationValue,
  getWarehouseSaleValue,
  type InvoicedSaleRow,
} from "@/lib/inventory";
import {
  addDaysKey,
  dayRangeDO,
  fmtDate,
  formatDayLong,
  formatMonthLong,
  formatWeekRange,
  mondayOf,
  monthRangeDO,
  resolveSalesPeriods,
  shiftMonth,
  weekRangeDO,
  type SalesPeriods,
} from "@/lib/dates";
import { formatRD } from "@/lib/pricing";
import { productDisplayName } from "@/lib/product-label";
import { Card } from "@/components/ui";
import { ProductThumb } from "@/components/product-thumb";

type Vista = "almacen" | "pedidos" | "facturado";
type Corte = "dia" | "semana" | "mes";

function parseVista(value: string | undefined): Vista {
  return value === "pedidos" || value === "facturado" ? value : "almacen";
}

function parseCorte(value: string | undefined): Corte {
  return value === "semana" || value === "mes" ? value : "dia";
}

function resumenHref(
  vista: Vista,
  corte: Corte,
  periods: SalesPeriods,
  patch: Partial<Pick<SalesPeriods, "day" | "week" | "month">> = {}
) {
  const next = { ...periods, ...patch };
  const params = new URLSearchParams();
  if (vista !== "almacen") params.set("vista", vista);
  if (corte !== "dia") params.set("corte", corte);
  if (next.day !== next.today) params.set("day", next.day);
  if (next.week !== mondayOf(next.today)) params.set("week", next.week);
  if (next.month !== next.today.slice(0, 7)) params.set("month", next.month);
  const q = params.toString();
  return q ? `/inventory/resumen?${q}` : "/inventory/resumen";
}

function Choice({
  href,
  label,
  amount,
  hint,
  selected,
}: {
  href: string;
  label: string;
  amount: string;
  hint?: string;
  selected: boolean;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={selected ? "page" : undefined}
      className={`flex min-h-[76px] flex-col items-center justify-center rounded-2xl px-1.5 py-2 text-center ${
        selected ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-border"
      }`}
    >
      <span className={`text-[11px] font-semibold leading-tight ${selected ? "text-white/80" : "text-muted"}`}>
        {label}
      </span>
      <span className="mt-1 text-[13px] font-semibold tabular-nums leading-tight">{amount}</span>
      {hint ? (
        <span className={`mt-0.5 text-[10px] font-medium ${selected ? "text-gold" : "text-muted"}`}>
          {hint}
        </span>
      ) : null}
    </Link>
  );
}

function FilterPill({
  href,
  label,
  selected,
}: {
  href: string;
  label: string;
  selected: boolean;
}) {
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

function StepLink({
  href,
  label,
  disabled,
}: {
  href?: string;
  label: string;
  disabled?: boolean;
}) {
  const className =
    "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-xl font-semibold text-ink";
  if (disabled || !href) {
    return (
      <span className={`${className} text-muted opacity-40`} aria-hidden>
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label={label === "‹" ? "Periodo anterior" : "Periodo siguiente"}
      className={className}
    >
      {label}
    </Link>
  );
}

function salesCount(rows: InvoicedSaleRow[]) {
  const sales = rows.filter((r) => r.kind === "facturada").length;
  const annuls = rows.filter((r) => r.kind === "anulada").length;
  const salesText = `${sales} factura${sales === 1 ? "" : "s"}`;
  if (annuls === 0) return salesText;
  return `${salesText} · ${annuls} anulada${annuls === 1 ? "" : "s"}`;
}

export default async function InventorySummaryPage({
  searchParams,
}: {
  searchParams: Promise<{
    vista?: string;
    corte?: string;
    day?: string;
    week?: string;
    month?: string;
  }>;
}) {
  const session = await auth();
  if (!isOpsManager(session!.user.role)) redirect("/inventory");

  const params = await searchParams;
  const vista = parseVista(params.vista);
  const corte = parseCorte(params.corte);
  const periods = resolveSalesPeriods(params);

  const range =
    corte === "semana"
      ? weekRangeDO(periods.week)
      : corte === "mes"
        ? monthRangeDO(periods.month)
        : dayRangeDO(periods.day);

  const [warehouse, transit, sales] = await Promise.all([
    getWarehouseSaleValue(),
    getTransitReservationValue(),
    getInvoicedSales(range.start, range.end),
  ]);

  const currentWeek = mondayOf(periods.today);
  const currentMonth = periods.today.slice(0, 7);
  const corteHint = corte === "semana" ? "Semana" : corte === "mes" ? "Mes" : "Día";
  const currentHint =
    corte === "semana" ? "Esta semana" : corte === "mes" ? "Este mes" : "Hoy";
  const rangeLabel =
    corte === "semana"
      ? formatWeekRange(periods.week)
      : corte === "mes"
        ? formatMonthLong(periods.month)
        : formatDayLong(periods.day);
  const atCurrent =
    corte === "semana"
      ? periods.week === currentWeek
      : corte === "mes"
        ? periods.month === currentMonth
        : periods.day === periods.today;
  const prevHref =
    corte === "semana"
      ? resumenHref(vista, corte, periods, { week: addDaysKey(periods.week, -7) })
      : corte === "mes"
        ? resumenHref(vista, corte, periods, { month: shiftMonth(periods.month, -1) })
        : resumenHref(vista, corte, periods, { day: addDaysKey(periods.day, -1) });
  const nextHref =
    corte === "semana"
      ? resumenHref(vista, corte, periods, { week: addDaysKey(periods.week, 7) })
      : corte === "mes"
        ? resumenHref(vista, corte, periods, { month: shiftMonth(periods.month, 1) })
        : resumenHref(vista, corte, periods, { day: addDaysKey(periods.day, 1) });

  const warehouseHint =
    warehouse.lines.length === 0
      ? "No hay mercancía en el almacén."
      : `${warehouse.lines.length} producto${warehouse.lines.length === 1 ? "" : "s"} · ${warehouse.units} unidades`;
  const transitHint =
    transit.orders.length === 0
      ? "No hay pedidos apartando mercancía en camino."
      : `${transit.orders.length} pedido${transit.orders.length === 1 ? "" : "s"} · ${transit.units} unidades`;

  return (
    <div>
      <Link
        href="/inventory"
        prefetch={false}
        className="mb-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold text-ink ring-1 ring-border"
      >
        <span aria-hidden>←</span>
        Volver a stock
      </Link>

      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Resumen de inventario</h1>
        <p className="mt-1 text-sm text-muted">
          Elige qué quieres ver. Los montos son al precio de venta y no cambian el stock.
        </p>
      </header>

      <div className="mb-4 grid grid-cols-3 gap-2" role="tablist" aria-label="Qué ver">
        <Choice
          href={resumenHref("almacen", corte, periods)}
          label="En almacén"
          amount={formatRD(warehouse.total)}
          selected={vista === "almacen"}
        />
        <Choice
          href={resumenHref("pedidos", corte, periods)}
          label="Pedidos"
          amount={formatRD(transit.total)}
          selected={vista === "pedidos"}
        />
        <Choice
          href={resumenHref("facturado", corte, periods)}
          label="Facturado"
          amount={formatRD(sales.total)}
          hint={corteHint}
          selected={vista === "facturado"}
        />
      </div>

      {vista === "facturado" ? (
        <div className="mb-4 grid grid-cols-3 gap-2" role="tablist" aria-label="Periodo">
          <FilterPill href={resumenHref(vista, "dia", periods)} label="Día" selected={corte === "dia"} />
          <FilterPill
            href={resumenHref(vista, "semana", periods)}
            label="Semana"
            selected={corte === "semana"}
          />
          <FilterPill href={resumenHref(vista, "mes", periods)} label="Mes" selected={corte === "mes"} />
        </div>
      ) : null}

      <Card>
        {vista === "facturado" ? (
          <div className="mb-4 flex items-center gap-2">
            <StepLink href={prevHref} label="‹" />
            <div className="min-w-0 flex-1 text-center">
              <p className="text-sm font-semibold text-ink first-letter:uppercase">{rangeLabel}</p>
              {atCurrent ? <p className="text-xs text-gold-dark">{currentHint}</p> : null}
            </div>
            <StepLink href={nextHref} label="›" disabled={atCurrent} />
          </div>
        ) : null}

        <p className="text-3xl font-semibold tabular-nums tracking-tight text-ink">
          {formatRD(
            vista === "almacen" ? warehouse.total : vista === "pedidos" ? transit.total : sales.total
          )}
        </p>
        <p className="mt-1 text-sm text-muted">
          {vista === "almacen" ? warehouseHint : vista === "pedidos" ? transitHint : salesCount(sales.rows)}
        </p>

        {vista === "almacen" && warehouse.lines.length > 0 ? (
          <ul className="mt-4 space-y-3 border-t border-border pt-3">
            {warehouse.lines.map((line) => (
              <li key={line.id}>
                <Link
                  href={`/inventory/${encodeURIComponent(line.sku)}`}
                  prefetch={false}
                  className="flex items-center gap-3"
                >
                  <ProductThumb
                    sku={line.sku}
                    alt={productDisplayName(line.name)}
                    imageUrl={line.imageUrl}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink">{productDisplayName(line.name)}</p>
                    <p className="text-sm text-muted">
                      {line.sku} · {line.qty} × {formatRD(line.unitPrice)}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">
                    {formatRD(line.amount)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        {vista === "pedidos" && transit.orders.length > 0 ? (
          <ul className="mt-4 space-y-3 border-t border-border pt-3">
            {transit.orders.map((order) => (
              <li key={order.quoteId} className="rounded-xl bg-background px-3 py-3">
                <Link
                  href={`/quotes/${order.quoteId}`}
                  prefetch={false}
                  className="flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      #{order.number} · {order.customerName}
                    </p>
                    <p className="text-sm text-muted">{order.units} unidades apartadas</p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">
                    {formatRD(order.amount)}
                  </p>
                </Link>
                <ul className="mt-2 space-y-1">
                  {order.lines.map((line, i) => (
                    <li key={`${line.sku}-${i}`} className="text-sm text-muted">
                      {productDisplayName(line.name)} · {line.qty} × {formatRD(line.unitPrice)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : null}

        {vista === "facturado" ? (
          sales.rows.length === 0 ? (
            <p className="mt-4 rounded-xl bg-background px-3 py-3 text-sm text-muted">
              No hay ventas facturadas en este periodo.
            </p>
          ) : (
            <ul className="mt-4 space-y-2 border-t border-border pt-3">
              {sales.rows.map((row) => (
                <li key={`${row.kind}-${row.quoteId}`}>
                  <Link
                    href={`/quotes/${row.quoteId}`}
                    prefetch={false}
                    className="flex items-center justify-between gap-3 rounded-xl bg-background px-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        #{row.number} · {row.customerName}
                      </p>
                      <p className="text-sm text-muted">
                        {row.kind === "facturada" ? "Facturada" : "Anulada"} ·{" "}
                        {fmtDate(row.at, "d MMM, h:mm a")}
                      </p>
                    </div>
                    <p
                      className={`shrink-0 text-sm font-semibold tabular-nums ${
                        row.amount < 0 ? "text-danger" : "text-ink"
                      }`}
                    >
                      {formatRD(row.amount)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </Card>

      <Link
        href="/inventory"
        prefetch={false}
        className="mt-6 flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white"
      >
        Volver a stock
      </Link>
    </div>
  );
}
