import { getDb, getDocsByIds, newId } from "./firebase";
import { round2 } from "./pricing";
import { addDaysKey, todayKeyDO } from "./dates";
import type {
  CheckAuditAction,
  CheckAuditChange,
  CheckAuditEntry,
  CheckAuditSnapshot,
  CheckStatus,
  CollectionMethod,
  Customer,
  GuaranteeCheck,
  Quote,
  QuoteStatus,
} from "./types";

/**
 * Cobros de las facturas: cheques de garantía y efectivo.
 *
 * Cada cobro guarda una copia del número de factura y del cliente para que
 * la proyección se pueda listar con una sola consulta por fecha de cobro.
 * `dueDate` es `YYYY-MM-DD`, así los rangos se comparan como texto.
 * Los documentos viejos no traen `method`: se tratan como cheque.
 */

const COLLECTION = "checks";
export const AUDIT_COLLECTION = "check_audit";

export type CheckActor = { id: string; name?: string | null };

const AUDIT_LABELS: Record<keyof CheckAuditSnapshot, string> = {
  quoteNumber: "Factura",
  customerName: "Cliente",
  amount: "Monto",
  dueDate: "Fecha de cobro",
  method: "Forma de cobro",
  bank: "Banco",
  checkNumber: "Número de cheque",
  drawer: "Quién gira",
  accountLast4: "Cuenta (últimos 4)",
  status: "Estado",
  notes: "Nota",
};

/** Los cobros anteriores al efectivo no traen `method`. */
export function isCash(c: Pick<GuaranteeCheck, "method">): boolean {
  return c.method === "EFECTIVO";
}

export function collectionMethodOf(c: Pick<GuaranteeCheck, "method">): CollectionMethod {
  return isCash(c) ? "EFECTIVO" : "CHEQUE";
}

function snapshotOf(c: GuaranteeCheck): CheckAuditSnapshot {
  return {
    quoteNumber: c.quoteNumber,
    customerName: c.customerName,
    amount: c.amount,
    dueDate: c.dueDate,
    method: collectionMethodOf(c),
    bank: c.bank,
    checkNumber: c.checkNumber,
    drawer: c.drawer,
    accountLast4: c.accountLast4,
    status: c.status,
    notes: c.notes,
  };
}

function shown(v: unknown): string {
  return v == null || v === "" ? "—" : String(v);
}

function diff(before: CheckAuditSnapshot, after: CheckAuditSnapshot): CheckAuditChange[] {
  const out: CheckAuditChange[] = [];
  for (const key of Object.keys(AUDIT_LABELS) as (keyof CheckAuditSnapshot)[]) {
    if (shown(before[key]) !== shown(after[key])) {
      out.push({ field: key, label: AUDIT_LABELS[key], from: shown(before[key]), to: shown(after[key]) });
    }
  }
  return out;
}

function auditEntry(
  action: CheckAuditAction,
  check: GuaranteeCheck,
  actor: CheckActor,
  before: CheckAuditSnapshot | null,
  after: CheckAuditSnapshot | null,
  at: string
): CheckAuditEntry {
  return {
    id: newId(),
    checkId: check.id,
    quoteId: check.quoteId,
    quoteNumber: check.quoteNumber,
    customerName: check.customerName,
    action,
    userId: actor.id,
    userName: actor.name || null,
    at,
    before,
    after,
    changes: before && after ? diff(before, after) : [],
    readByAi: action === "CREADO" ? check.readByAi : undefined,
  };
}

/** Escribe el cambio del cheque y su registro de auditoría juntos: o se guardan los dos o ninguno. */
async function commitWithAudit(
  write: (batch: FirebaseFirestore.WriteBatch) => void,
  entry: CheckAuditEntry
) {
  const db = getDb();
  const batch = db.batch();
  write(batch);
  // Sin campos `undefined`, que Firestore no acepta.
  const plain = JSON.parse(JSON.stringify(entry)) as CheckAuditEntry;
  batch.set(db.collection(AUDIT_COLLECTION).doc(entry.id), plain);
  await batch.commit();
}

/** Estados de factura en los que se pueden registrar cheques. */
const OPEN_QUOTE: QuoteStatus[] = ["RESERVED", "CONFIRMED"];

export type CheckInput = {
  quoteId?: string;
  customerName?: string;
  amount: number;
  dueDate: string;
  bank?: string;
  checkNumber?: string;
  drawer?: string;
  accountLast4?: string;
  notes?: string;
  readByAi?: boolean;
};

export type CashInput = {
  quoteId?: string;
  customerName?: string;
  amount: number;
  dueDate: string;
  notes?: string;
};

function clean(value: string | undefined): string | null {
  const v = (value || "").trim();
  return v ? v : null;
}

/** Deja solo los últimos 4 dígitos, nunca más. */
export function onlyLast4(value: string | null | undefined): string | null {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

function normalizeNumber(value: string | null): string | null {
  return value ? value.replace(/\s+/g, "").replace(/^0+(?=\d)/, "") : null;
}

function normalizeBank(value: string | null): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/banco|bank|\s+|\./g, "");
}

async function loadQuoteForCheck(quoteId: string): Promise<{ quote: Quote; customer?: Customer }> {
  const doc = await getDb().collection("quotes").doc(quoteId).get();
  if (!doc.exists) throw new Error("Factura no encontrada");
  const quote = { id: doc.id, ...doc.data() } as Quote;
  const customers = await getDocsByIds<Customer>("customers", [quote.customerId]);
  return { quote, customer: customers.get(quote.customerId) };
}

/** Una factura se cobra en cheques o en efectivo, no en las dos formas. */
async function assertQuoteAllows(quoteId: string, method: CollectionMethod) {
  const existing = await listChecksForQuote(quoteId);
  if (method === "CHEQUE" && existing.some(isCash)) {
    throw new Error("Esta factura ya tiene un cobro en efectivo. No se mezclan efectivo y cheques.");
  }
  if (method === "EFECTIVO" && existing.some((c) => !isCash(c))) {
    throw new Error("Esta factura ya tiene cheques. No se mezclan efectivo y cheques.");
  }
}

function assertCashDate(dueDate: string) {
  if (dueDate > todayKeyDO()) {
    throw new Error("El efectivo se registra el día en que se recibió. No se deja para una fecha futura.");
  }
}

/** Avisa si ese número de cheque del mismo banco ya está registrado. */
async function assertNotDuplicate(
  checkNumber: string | null,
  bank: string | null,
  exceptId?: string
) {
  const wanted = normalizeNumber(checkNumber);
  if (!wanted) return;
  const snap = await getDb()
    .collection(COLLECTION)
    .where("checkNumber", "==", checkNumber)
    .get();
  for (const doc of snap.docs) {
    if (doc.id === exceptId) continue;
    const other = doc.data() as GuaranteeCheck;
    if (normalizeNumber(other.checkNumber) !== wanted) continue;
    if (bank && other.bank && normalizeBank(bank) !== normalizeBank(other.bank)) continue;
    throw new Error(
      other.quoteNumber
        ? `Ese cheque ya está registrado en la factura #${other.quoteNumber} (${other.customerName}).`
        : `Ese cheque ya está registrado para ${other.customerName}.`
    );
  }
}

export async function createCheck(
  input: CheckInput,
  user: { id: string; name?: string | null }
): Promise<GuaranteeCheck> {
  // El pedido es opcional. Si viene, el cliente sale del pedido; si no, del
  // nombre escrito (o de quien gira el cheque).
  let link: Pick<GuaranteeCheck, "quoteId" | "quoteNumber" | "customerId" | "customerName">;
  if (input.quoteId) {
    const { quote, customer } = await loadQuoteForCheck(input.quoteId);
    if (!OPEN_QUOTE.includes(quote.status)) {
      throw new Error("Solo se registran cheques de pedidos reservados o facturados.");
    }
    await assertQuoteAllows(quote.id, "CHEQUE");
    link = {
      quoteId: quote.id,
      quoteNumber: Number(quote.number || 0),
      customerId: quote.customerId,
      customerName: customer?.name || "Cliente",
    };
  } else {
    const name = clean(input.customerName) || clean(input.drawer);
    if (!name) throw new Error("Elige el pedido o escribe el cliente.");
    link = { quoteId: null, quoteNumber: null, customerId: null, customerName: name };
  }

  const bank = clean(input.bank);
  const checkNumber = clean(input.checkNumber);
  await assertNotDuplicate(checkNumber, bank);

  const now = new Date().toISOString();
  const check: GuaranteeCheck = {
    id: newId(),
    ...link,
    amount: round2(input.amount),
    dueDate: input.dueDate,
    method: "CHEQUE",
    bank,
    checkNumber,
    drawer: clean(input.drawer),
    accountLast4: onlyLast4(input.accountLast4),
    status: "PENDIENTE",
    statusAt: null,
    notes: clean(input.notes),
    readByAi: Boolean(input.readByAi),
    createdById: user.id,
    createdByName: user.name || null,
    createdAt: now,
    updatedAt: now,
  };
  const ref = getDb().collection(COLLECTION).doc(check.id);
  await commitWithAudit(
    (b) => b.set(ref, check),
    auditEntry("CREADO", check, user, null, snapshotOf(check), now)
  );
  return check;
}

export async function getCheck(id: string): Promise<GuaranteeCheck | null> {
  const doc = await getDb().collection(COLLECTION).doc(id).get();
  return doc.exists ? ({ id: doc.id, ...doc.data() } as GuaranteeCheck) : null;
}

/** Corrige los datos del cheque. El pedido no cambia; sin pedido se puede corregir el cliente. */
export async function updateCheck(
  id: string,
  input: Omit<CheckInput, "quoteId" | "readByAi">,
  actor: CheckActor
): Promise<void> {
  const existing = await getCheck(id);
  if (!existing) throw new Error("Cheque no encontrado");
  if (isCash(existing)) throw new Error("Este cobro es en efectivo.");
  const bank = clean(input.bank);
  const checkNumber = clean(input.checkNumber);
  await assertNotDuplicate(checkNumber, bank, id);
  const now = new Date().toISOString();
  const patch = {
    amount: round2(input.amount),
    dueDate: input.dueDate,
    bank,
    checkNumber,
    drawer: clean(input.drawer),
    accountLast4: onlyLast4(input.accountLast4),
    notes: clean(input.notes),
    // Sin pedido, el cliente es el nombre escrito y se puede corregir.
    ...(!existing.quoteId && clean(input.customerName)
      ? { customerName: clean(input.customerName) as string }
      : {}),
    updatedAt: now,
  };
  const updated: GuaranteeCheck = { ...existing, ...patch };
  const entry = auditEntry("EDITADO", existing, actor, snapshotOf(existing), snapshotOf(updated), now);
  if (entry.changes.length === 0) return;
  const ref = getDb().collection(COLLECTION).doc(id);
  await commitWithAudit((b) => b.update(ref, patch), entry);
}

export async function setCheckStatus(
  id: string,
  status: CheckStatus,
  actor: CheckActor
): Promise<void> {
  const existing = await getCheck(id);
  if (!existing) throw new Error("Cheque no encontrado");
  if (isCash(existing)) {
    throw new Error("El efectivo ya queda cobrado al registrarlo.");
  }
  if (existing.status === status) return;
  const now = new Date().toISOString();
  const patch = {
    status,
    statusAt: status === "PENDIENTE" ? null : now,
    updatedAt: now,
  };
  const ref = getDb().collection(COLLECTION).doc(id);
  await commitWithAudit(
    (b) => b.update(ref, patch),
    auditEntry(
      "ESTADO",
      existing,
      actor,
      snapshotOf(existing),
      snapshotOf({ ...existing, ...patch }),
      now
    )
  );
}

export async function createCash(
  input: CashInput,
  user: { id: string; name?: string | null }
): Promise<GuaranteeCheck> {
  assertCashDate(input.dueDate);

  let link: Pick<GuaranteeCheck, "quoteId" | "quoteNumber" | "customerId" | "customerName">;
  if (input.quoteId) {
    const { quote, customer } = await loadQuoteForCheck(input.quoteId);
    if (!OPEN_QUOTE.includes(quote.status)) {
      throw new Error("Solo se registra efectivo de pedidos reservados o facturados.");
    }
    await assertQuoteAllows(quote.id, "EFECTIVO");
    link = {
      quoteId: quote.id,
      quoteNumber: Number(quote.number || 0),
      customerId: quote.customerId,
      customerName: customer?.name || "Cliente",
    };
  } else {
    const name = clean(input.customerName);
    if (!name) throw new Error("Escribe el cliente, o elige el pedido si quieres enlazarlo.");
    link = { quoteId: null, quoteNumber: null, customerId: null, customerName: name };
  }

  const now = new Date().toISOString();
  const cash: GuaranteeCheck = {
    id: newId(),
    ...link,
    amount: round2(input.amount),
    dueDate: input.dueDate,
    method: "EFECTIVO",
    bank: null,
    checkNumber: null,
    drawer: null,
    accountLast4: null,
    status: "COBRADO",
    statusAt: now,
    notes: clean(input.notes),
    readByAi: false,
    createdById: user.id,
    createdByName: user.name || null,
    createdAt: now,
    updatedAt: now,
  };
  const ref = getDb().collection(COLLECTION).doc(cash.id);
  await commitWithAudit(
    (b) => b.set(ref, cash),
    auditEntry("CREADO", cash, user, null, snapshotOf(cash), now)
  );
  return cash;
}

/** Corrige un cobro en efectivo. El pedido no cambia; sin pedido se puede corregir el cliente. */
export async function updateCash(
  id: string,
  input: Omit<CashInput, "quoteId">,
  actor: CheckActor
): Promise<void> {
  const existing = await getCheck(id);
  if (!existing) throw new Error("Cobro no encontrado");
  if (!isCash(existing)) throw new Error("Este cobro es un cheque.");
  assertCashDate(input.dueDate);
  const now = new Date().toISOString();
  const patch = {
    amount: round2(input.amount),
    dueDate: input.dueDate,
    notes: clean(input.notes),
    ...(!existing.quoteId && clean(input.customerName)
      ? { customerName: clean(input.customerName) as string }
      : {}),
    updatedAt: now,
  };
  const updated: GuaranteeCheck = { ...existing, ...patch };
  const entry = auditEntry("EDITADO", existing, actor, snapshotOf(existing), snapshotOf(updated), now);
  if (entry.changes.length === 0) return;
  const ref = getDb().collection(COLLECTION).doc(id);
  await commitWithAudit((b) => b.update(ref, patch), entry);
}

export async function deleteCheck(id: string, actor: CheckActor): Promise<void> {
  const existing = await getCheck(id);
  if (!existing) throw new Error("Cobro no encontrado");
  const ref = getDb().collection(COLLECTION).doc(id);
  await commitWithAudit(
    (b) => b.delete(ref),
    auditEntry("BORRADO", existing, actor, snapshotOf(existing), null, new Date().toISOString())
  );
}

/** Historial de cheques, más reciente primero. Fechas `YYYY-MM-DD` en hora RD. */
export async function listCheckAudit(opts: {
  from: string;
  to: string;
  limit?: number;
}): Promise<CheckAuditEntry[]> {
  const snap = await getDb()
    .collection(AUDIT_COLLECTION)
    .where("at", ">=", `${opts.from}T04:00:00.000Z`)
    .where("at", "<", `${addDaysKey(opts.to, 1)}T04:00:00.000Z`)
    .orderBy("at", "desc")
    .limit(opts.limit ?? 500)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CheckAuditEntry);
}

async function withQuoteStatus(checks: GuaranteeCheck[]): Promise<GuaranteeCheck[]> {
  const quotes = await getDocsByIds<Quote>(
    "quotes",
    checks.map((c) => c.quoteId)
  );
  for (const c of checks) c.quoteStatus = c.quoteId ? quotes.get(c.quoteId)?.status : undefined;
  return checks;
}

/** Para contar clientes: el del pedido, o el nombre escrito si no hay pedido. */
export function customerKey(check: GuaranteeCheck): string {
  return check.customerId || `nombre:${check.customerName.trim().toLowerCase()}`;
}

/** ¿Cuenta este cheque en los totales? No si su factura se anuló. */
export function countsInProjection(check: GuaranteeCheck): boolean {
  return check.quoteStatus !== "CANCELLED" && check.quoteStatus !== "EXPIRED";
}

function byDueDate(a: GuaranteeCheck, b: GuaranteeCheck) {
  return a.dueDate.localeCompare(b.dueDate) || a.customerName.localeCompare(b.customerName, "es");
}

export async function listChecksForQuote(quoteId: string): Promise<GuaranteeCheck[]> {
  const snap = await getDb()
    .collection(COLLECTION)
    .where("quoteId", "==", quoteId)
    .get();
  const checks = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GuaranteeCheck);
  return checks.sort(byDueDate);
}

/** Cheques con fecha de cobro en `[startKey, endKey)` (fechas `YYYY-MM-DD`). */
export async function listChecksInRange(
  startKey: string,
  endKeyExclusive: string
): Promise<GuaranteeCheck[]> {
  const snap = await getDb()
    .collection(COLLECTION)
    .where("dueDate", ">=", startKey)
    .where("dueDate", "<", endKeyExclusive)
    .orderBy("dueDate", "asc")
    .get();
  const checks = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GuaranteeCheck);
  await withQuoteStatus(checks);
  return checks.sort(byDueDate);
}

/** Cheques por cobrar cuya fecha ya pasó. */
export async function listOverdueChecks(today = todayKeyDO()): Promise<GuaranteeCheck[]> {
  const snap = await getDb()
    .collection(COLLECTION)
    .where("status", "==", "PENDIENTE")
    .get();
  const checks = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as GuaranteeCheck)
    .filter((c) => !isCash(c) && c.dueDate < today);
  await withQuoteStatus(checks);
  return checks.filter(countsInProjection).sort(byDueDate);
}

export type CheckTotals = {
  count: number;
  total: number;
  pending: number;
  collected: number;
  bounced: number;
};

export function sumChecks(checks: GuaranteeCheck[]): CheckTotals {
  const totals: CheckTotals = { count: 0, total: 0, pending: 0, collected: 0, bounced: 0 };
  for (const c of checks) {
    if (!countsInProjection(c)) continue;
    totals.count += 1;
    totals.total = round2(totals.total + c.amount);
    if (c.status === "COBRADO") totals.collected = round2(totals.collected + c.amount);
    else if (c.status === "DEVUELTO") totals.bounced = round2(totals.bounced + c.amount);
    else totals.pending = round2(totals.pending + c.amount);
  }
  return totals;
}

/** Lo que entra al panel: por cobrar esta semana y lo vencido. */
export async function getCollectionsSnapshot(today = todayKeyDO()) {
  const weekEnd = addDaysKey(today, 7);
  const [next7, overdue] = await Promise.all([
    listChecksInRange(today, weekEnd),
    listOverdueChecks(today),
  ]);
  const pendingNext7 = next7.filter((c) => c.status === "PENDIENTE" && countsInProjection(c));
  return {
    next7Total: round2(pendingNext7.reduce((s, c) => s + c.amount, 0)),
    next7Count: pendingNext7.length,
    overdueTotal: round2(overdue.reduce((s, c) => s + c.amount, 0)),
    overdueCount: overdue.length,
  };
}

/** Facturas abiertas para escoger a cuál pertenece un cheque. */
export async function listQuotesForChecks(limit = 300): Promise<
  {
    id: string;
    number: number;
    customerName: string;
    total: number;
    status: QuoteStatus;
    createdAt: string;
  }[]
> {
  const snap = await getDb()
    .collection("quotes")
    .orderBy("createdAt", "desc")
    .limit(limit)
    .get();
  const quotes = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as Quote)
    .filter((q) => OPEN_QUOTE.includes(q.status));
  const customers = await getDocsByIds<Customer>(
    "customers",
    quotes.map((q) => q.customerId)
  );
  return quotes.map((q) => ({
    id: q.id,
    number: Number(q.number || 0),
    customerName: customers.get(q.customerId)?.name || "Cliente",
    total: Number(q.total || 0),
    status: q.status,
    createdAt: q.createdAt,
  }));
}
