import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { countsInProjection, customerKey, isCash, listChecksInRange, sumChecks } from "@/lib/checks";
import { ESTADO_TO_STATUS, estadoLabel, rangeOf, resolveView, type Estado } from "@/lib/checks-view";
import { addDaysKey, formatDayLong } from "@/lib/dates";
import { checkStatusLabel } from "@/lib/labels";
import { round2 } from "@/lib/pricing";
import { ChecksProjectionDocument, type ChecksPdfDay } from "@/lib/pdf/checks-projection-document";

/** La relación de cobros en PDF, con el mismo filtro que la pantalla de cobros. */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!canManageChecks(session.user.role)) {
    return NextResponse.json({ error: "Solo dueño y administración" }, { status: 403 });
  }

  const sp = new URL(req.url).searchParams;
  const view = resolveView({
    corte: sp.get("corte") ?? undefined,
    estado: sp.get("estado") ?? undefined,
    day: sp.get("day") ?? undefined,
    week: sp.get("week") ?? undefined,
    month: sp.get("month") ?? undefined,
    desde: sp.get("desde") ?? undefined,
    hasta: sp.get("hasta") ?? undefined,
  });
  const range = rangeOf(view);

  const inRange = await listChecksInRange(range.start, range.end);
  const totals = sumChecks(inRange);
  const shown =
    view.estado === "todos"
      ? inRange
      : inRange.filter((c) => c.status === ESTADO_TO_STATUS[view.estado as Exclude<Estado, "todos">]);
  const counted = shown.filter(countsInProjection);

  const byDay = new Map<string, ChecksPdfDay>();
  for (const c of shown) {
    const day = byDay.get(c.dueDate) || { label: formatDayLong(c.dueDate), total: 0, rows: [] };
    const annulled = !countsInProjection(c);
    if (!annulled) day.total = round2(day.total + c.amount);
    day.rows.push({
      customerName: c.customerName,
      quoteNumber: c.quoteNumber,
      bank: isCash(c) ? "Efectivo" : c.bank,
      checkNumber: isCash(c) ? null : c.checkNumber,
      statusLabel: checkStatusLabel(c.status),
      amount: c.amount,
      annulled,
    });
    byDay.set(c.dueDate, day);
  }

  const data = {
    generatedAt: new Date(),
    generatedBy: session.user.name ?? null,
    periodLabel: range.label,
    filterLabel: estadoLabel(view.estado) || null,
    total: round2(counted.reduce((s, c) => s + c.amount, 0)),
    count: shown.length,
    customers: new Set(counted.map(customerKey)).size,
    pending: totals.pending,
    collected: totals.collected,
    bounced: totals.bounced,
    days: [...byDay.values()],
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const buffer = await renderToBuffer(<ChecksProjectionDocument data={data} /> as any);
  const last = addDaysKey(range.end, -1);
  const filename = `cobros-${range.start}${last === range.start ? "" : `-al-${last}`}.pdf`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
