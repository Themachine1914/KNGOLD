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
import { Badge, Card } from "@/components/ui";
import { ProductThumb } from "@/components/product-thumb";

function resumenHref(
  current: SalesPeriods,
  patch: Partial<Pick<SalesPeriods, "day" | "week" | "month">>
) {
  const next = { ...current, ...patch };
  const params = new URLSearchParams();
  if (next.day !== next.today) params.set("day", next.day);
  if (next.week !== mondayOf(next.today)) params.set("week", next.week);
  if (next.month !== next.today.slice(0, 7)) params.set("month", next.month);
  const q = params.toString();
  return q ? `/inventory/resumen?${q}` : "/inventory/resumen";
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
    <Link href={href} prefetch={false} aria-label={label === "‹" ? "Periodo anterior" : "Periodo siguiente"} className={className}>
      {label}
    </Link>
  );
}

function MoneyTotal({ amount, hint }: { amount: number; hint: string }) {
  return (
    <div>
      <p className="text-3xl font-semibold tabular-nums tracking-tight text-ink">
        {formatRD(amount)}
      </p>
      <p className="mt-1 text-sm text-muted">{hint}</p>
    </div>
  );
}

function SaleRows({ rows }: { rows: InvoicedSaleRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-xl bg-background px-3 py-3 text-sm text-muted">
        No hay ventas facturadas en este periodo.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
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
  );
}

function PeriodCard({
  title,
  badge,
  rangeLabel,
  total,
  countLabel,
  rows,
  prevHref,
  nextHref,
  atCurrent,
}: {
  title: string;
  badge: string;
  rangeLabel: string;
  total: number;
  countLabel: string;
  rows: InvoicedSaleRow[];
  prevHref: string;
  nextHref: string;
  atCurrent: boolean;
}) {
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-ink">{title}</p>
          <p className="text-sm text-muted first-letter:uppercase">{rangeLabel}</p>
        </div>
        {atCurrent ? <Badge tone="gold">{badge}</Badge> : null}
      </div>
      <div className="flex items-center gap-2">
        <StepLink href={prevHref} label="‹" />
        <div className="min-w-0 flex-1 text-center">
          <p className="text-2xl font-semibold tabular-nums text-ink">{formatRD(total)}</p>
          <p className="text-xs text-muted">{countLabel}</p>
        </div>
        <StepLink href={nextHref} label="›" disabled={atCurrent} />
      </div>
      <SaleRows rows={rows} />
    </Card>
  );
}

export default async function InventorySummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string; week?: string; month?: string }>;
}) {
  const session = await auth();
  if (!isOpsManager(session!.user.role)) redirect("/inventory");

  const params = await searchParams;
  const periods = resolveSalesPeriods(params);
  const dayRange = dayRangeDO(periods.day);
  const weekRange = weekRangeDO(periods.week);
  const monthRange = monthRangeDO(periods.month);

  const [warehouse, transit, daySales, weekSales, monthSales] = await Promise.all([
    getWarehouseSaleValue(),
    getTransitReservationValue(),
    getInvoicedSales(dayRange.start, dayRange.end),
    getInvoicedSales(weekRange.start, weekRange.end),
    getInvoicedSales(monthRange.start, monthRange.end),
  ]);

  const currentWeek = mondayOf(periods.today);
  const currentMonth = periods.today.slice(0, 7);
  const salesCount = (rows: InvoicedSaleRow[]) => {
    const sales = rows.filter((r) => r.kind === "facturada").length;
    const annuls = rows.filter((r) => r.kind === "anulada").length;
    const salesText = `${sales} factura${sales === 1 ? "" : "s"}`;
    if (annuls === 0) return salesText;
    return `${salesText} · ${annuls} anulada${annuls === 1 ? "" : "s"}`;
  };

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
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Resumen de inventario
        </h1>
        <p className="mt-1 text-sm text-muted">
          Totales al precio de venta. Solo consulta: no cambia stock ni pedidos.
        </p>
      </header>

      <Card className="mb-3">
        <p className="text-sm font-semibold tracking-wide text-muted">En almacén</p>
        <div className="mt-2">
          <MoneyTotal
            amount={warehouse.total}
            hint={
              warehouse.lines.length === 0
                ? "No hay mercancía en el almacén."
                : `${warehouse.lines.length} producto${warehouse.lines.length === 1 ? "" : "s"} · ${warehouse.units} unidades`
            }
          />
        </div>
        {warehouse.lines.length > 0 ? (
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
                    <p className="truncate font-semibold text-ink">
                      {productDisplayName(line.name)}
                    </p>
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
      </Card>

      <Card className="mb-5">
        <p className="text-sm font-semibold tracking-wide text-muted">
          Apartado del tránsito
        </p>
        <div className="mt-2">
          <MoneyTotal
            amount={transit.total}
            hint={
              transit.orders.length === 0
                ? "No hay pedidos apartando mercancía en camino."
                : `${transit.orders.length} pedido${transit.orders.length === 1 ? "" : "s"} · ${transit.units} unidades`
            }
          />
        </div>
        {transit.orders.length > 0 ? (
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
      </Card>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Facturado</h2>
          <p className="mt-1 text-sm text-muted">
            Abre en hoy, esta semana y este mes. Con las flechas ves días, semanas
            o meses anteriores.
          </p>
        </div>

        <PeriodCard
          title="Por día"
          badge="Hoy"
          rangeLabel={formatDayLong(periods.day)}
          total={daySales.total}
          countLabel={salesCount(daySales.rows)}
          rows={daySales.rows}
          atCurrent={periods.day === periods.today}
          prevHref={resumenHref(periods, { day: addDaysKey(periods.day, -1) })}
          nextHref={resumenHref(periods, { day: addDaysKey(periods.day, 1) })}
        />
        <PeriodCard
          title="Por semana"
          badge="Esta semana"
          rangeLabel={formatWeekRange(periods.week)}
          total={weekSales.total}
          countLabel={salesCount(weekSales.rows)}
          rows={weekSales.rows}
          atCurrent={periods.week === currentWeek}
          prevHref={resumenHref(periods, { week: addDaysKey(periods.week, -7) })}
          nextHref={resumenHref(periods, { week: addDaysKey(periods.week, 7) })}
        />
        <PeriodCard
          title="Por mes"
          badge="Este mes"
          rangeLabel={formatMonthLong(periods.month)}
          total={monthSales.total}
          countLabel={salesCount(monthSales.rows)}
          rows={monthSales.rows}
          atCurrent={periods.month === currentMonth}
          prevHref={resumenHref(periods, { month: shiftMonth(periods.month, -1) })}
          nextHref={resumenHref(periods, { month: shiftMonth(periods.month, 1) })}
        />
      </section>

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
