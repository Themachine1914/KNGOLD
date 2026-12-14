import {
  addDaysKey,
  formatDayLong,
  formatMonthLong,
  formatWeekRange,
  mondayOf,
  shiftMonth,
  todayKeyDO,
} from "@/lib/dates";
import type { CheckStatus } from "@/lib/types";

/**
 * Qué parte de la proyección de cobros se está viendo (día, semana, mes o
 * rango, y estado). La usan la pantalla de cobros y su PDF, para que los dos
 * muestren lo mismo con el mismo filtro.
 */
export type Corte = "dia" | "semana" | "mes" | "rango";
export type Estado = "todos" | "pendiente" | "cobrado" | "devuelto";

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

export function shortDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

export type View = {
  corte: Corte;
  estado: Estado;
  day: string;
  week: string;
  month: string;
  desde: string;
  hasta: string;
  today: string;
};

export function resolveView(p: {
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

export function href(view: View, patch: Partial<View> = {}): string {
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
export function rangeOf(view: View): { start: string; end: string; label: string; current: string | null } {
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

export const ESTADO_TO_STATUS: Record<Exclude<Estado, "todos">, CheckStatus> = {
  pendiente: "PENDIENTE",
  cobrado: "COBRADO",
  devuelto: "DEVUELTO",
};


export type ViewParams = {
  corte?: string;
  estado?: string;
  day?: string;
  week?: string;
  month?: string;
  desde?: string;
  hasta?: string;
};

/** Los mismos parámetros de la pantalla, para pedir el PDF de lo que se ve. */
export function pdfHref(view: View): string {
  const q = href(view).split("?")[1];
  return q ? `/api/checks/pdf?${q}` : "/api/checks/pdf";
}

export function estadoLabel(estado: Estado): string {
  return estado === "pendiente"
    ? "por cobrar"
    : estado === "cobrado"
      ? "cobrados"
      : estado === "devuelto"
        ? "devueltos"
        : "";
}
