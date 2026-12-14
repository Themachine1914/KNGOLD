import { format, formatDistanceToNow, isValid, parseISO } from "date-fns";
import { es } from "date-fns/locale";

/**
 * Formateo de fechas tolerante a documentos incompletos.
 *
 * En Firestore no hay esquema: un documento escrito a mano o por un seed
 * viejo puede no traer `createdAt`. `parseISO(undefined)` lanza TypeError y
 * `format()` sobre una fecha inválida lanza RangeError, así que un solo
 * documento malo mandaba la pantalla entera a error.tsx.
 */
export function fmtDate(iso: string | null | undefined, pattern: string): string {
  if (!iso) return "—";
  const d = parseISO(iso);
  if (!isValid(d)) return "—";
  // Las horas se muestran en hora de RD: en Vercel el servidor corre en UTC.
  // Solo si el patrón lleva hora; una fecha sola ("2026-10-20") se correría de día.
  return format(/[Hh]/.test(pattern) ? toDoWallTime(d) : d, pattern, { locale: es });
}

const DO_TZ = "America/Santo_Domingo";

/** La misma hora de reloj que en Santo Domingo, sin importar la zona del servidor. */
function toDoWallTime(d: Date): Date {
  return new Date(d.toLocaleString("en-US", { timeZone: DO_TZ }));
}

/** "hace 5 minutos", "en 2 días". Devuelve "—" si la fecha no sirve. */
export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = parseISO(iso);
  return isValid(d) ? formatDistanceToNow(d, { addSuffix: true, locale: es }) : "—";
}

/** La fecha si es válida, o `null`. Para cálculos, no para mostrar. */
export function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = parseISO(iso);
  return isValid(d) ? d : null;
}

/**
 * ¿Ya pasó esta fecha? Devuelve false si falta o es inválida.
 *
 * Vive aquí y no en la página porque `react-hooks/purity` marca `Date.now()`
 * llamado directamente en el cuerpo de un componente.
 */
export function isExpired(iso: string | null | undefined): boolean {
  const d = toDate(iso);
  return !!d && d.getTime() <= Date.now();
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;

/** Fecha de calendario en República Dominicana, `YYYY-MM-DD`. */
export function todayKeyDO(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(utc.getUTCDate()).padStart(2, "0");
  return `${utc.getUTCFullYear()}-${mm}-${dd}`;
}

/** Lunes de la semana que contiene `key`. La semana va de lunes a domingo. */
export function mondayOf(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const delta = weekday === 0 ? 6 : weekday - 1;
  return addDaysKey(key, -delta);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1 + delta, 1));
  const mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
  return `${utc.getUTCFullYear()}-${mm}`;
}

/** Medianoche de ese día en Santo Domingo, en ISO UTC. RD no cambia el reloj. */
export function startOfDayDO(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 4, 0, 0)).toISOString();
}

function isRealDay(key: string): boolean {
  if (!DAY_KEY.test(key)) return false;
  const [y, m, d] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return (
    utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d
  );
}

function isRealMonth(month: string): boolean {
  if (!MONTH_KEY.test(month)) return false;
  const m = Number(month.slice(5, 7));
  return m >= 1 && m <= 12;
}

export type SalesPeriods = {
  today: string;
  day: string;
  week: string;
  month: string;
};

/**
 * Día, semana (lunes) y mes a mostrar. Si el filtro viene vacío, inválido o
 * en el futuro, se queda en el periodo actual de República Dominicana.
 */
export function resolveSalesPeriods(
  input: { day?: string; week?: string; month?: string },
  now = new Date()
): SalesPeriods {
  const today = todayKeyDO(now);
  const currentWeek = mondayOf(today);
  const currentMonth = today.slice(0, 7);

  let day = input.day && isRealDay(input.day) ? input.day : today;
  if (day > today) day = today;

  let week =
    input.week && isRealDay(input.week) ? mondayOf(input.week) : currentWeek;
  if (week > currentWeek) week = currentWeek;

  let month = input.month && isRealMonth(input.month) ? input.month : currentMonth;
  if (month > currentMonth) month = currentMonth;

  return { today, day, week, month };
}

export function dayRangeDO(key: string): { start: string; end: string } {
  return { start: startOfDayDO(key), end: startOfDayDO(addDaysKey(key, 1)) };
}

export function weekRangeDO(monday: string): { start: string; end: string } {
  return { start: startOfDayDO(monday), end: startOfDayDO(addDaysKey(monday, 7)) };
}

export function monthRangeDO(month: string): { start: string; end: string } {
  return {
    start: startOfDayDO(`${month}-01`),
    end: startOfDayDO(`${shiftMonth(month, 1)}-01`),
  };
}

function noonDO(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 16));
}

export function formatDayLong(key: string): string {
  return new Intl.DateTimeFormat("es-DO", {
    timeZone: DO_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(noonDO(key));
}

export function formatWeekRange(monday: string): string {
  const sunday = addDaysKey(monday, 6);
  const left = new Intl.DateTimeFormat("es-DO", {
    timeZone: DO_TZ,
    day: "numeric",
    month: "short",
  }).format(noonDO(monday));
  const right = new Intl.DateTimeFormat("es-DO", {
    timeZone: DO_TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(noonDO(sunday));
  return `${left} – ${right}`;
}

export function formatMonthLong(month: string): string {
  return new Intl.DateTimeFormat("es-DO", {
    timeZone: DO_TZ,
    month: "long",
    year: "numeric",
  }).format(noonDO(`${month}-01`));
}
