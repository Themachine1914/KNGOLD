import { z } from "zod";

/**
 * Esquemas de entrada de la API.
 *
 * Las rutas coercían los tipos a mano (`Number(l.qty)`), lo que dejaba pasar
 * cantidades fraccionarias y `NaN`: una cotización podía guardar `qty = 2`
 * y cobrar `2.9 × precio`. Todo lo que entra por HTTP pasa por aquí.
 */

/** Texto opcional: "" y espacios en blanco cuentan como ausente. */
const optionalText = (max: number) =>
  z
    .string()
    // El trim va ANTES del max: si no, un RNC de 50 caracteres rodeado de
    // espacios se rechazaba por "demasiado largo", y con el mensaje de zod
    // en inglés.
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .optional()
    .transform((v) => (v ? v : undefined));

const qty = z
  .number({ error: "Falta la cantidad, o no es un número." })
  .int("La cantidad debe ser un número entero.")
  .positive("La cantidad debe ser mayor que cero.")
  .max(100_000, "Cantidad demasiado grande.");

const lineSchema = z.object({
  productId: z.string({ error: "Falta el producto." }).min(1, "Falta el producto."),
  qty,
});

export const quoteInputSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(1, "El cliente es obligatorio.").max(200),
    rnc: optionalText(50),
    phone: optionalText(50),
    address: optionalText(300),
    email: optionalText(200),
    existingId: optionalText(100),
  }),
  includeItbis: z.boolean().default(false),
  notes: optionalText(500),
  lines: z.array(lineSchema).min(1, "Agrega al menos un producto."),
});

export const importInputSchema = z.object({
  supplier: optionalText(200),
  /** El formulario manda YYYY-MM-DD; la hora la fija la ruta. */
  eta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
    // El regex acepta "2026-02-31", y `new Date` lo convierte en el 3 de
    // marzo en vez de fallar: la ETA se guardaba en otro día sin avisar.
    .refine(
      (v) => new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v,
      "Esa fecha no existe."
    ),
  notes: optionalText(500),
  status: z.enum(["ORDERED", "IN_TRANSIT"]).default("ORDERED"),
  lines: z.array(lineSchema).min(1, "Agrega al menos un producto."),
});

export const adjustInputSchema = z.object({
  productId: z.string().min(1),
  qtyDelta: z
    .number({ error: "Falta la cantidad del ajuste, o no es un número." })
    .int("El ajuste debe ser un número entero.")
    .refine((n) => n !== 0, "El ajuste no puede ser cero.")
    .refine((n) => Math.abs(n) <= 100_000, "Ajuste demasiado grande."),
  note: optionalText(500),
});

const dayKey = z
  .string({ error: "Falta la fecha de cobro." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de cobro inválida.")
  .refine(
    (v) => new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v,
    "Esa fecha no existe."
  );

/** Datos de un cheque de garantía, ya revisados por la persona. */
export const checkFieldsSchema = z.object({
  amount: z
    .number({ error: "Falta el monto, o no es un número." })
    .positive("El monto debe ser mayor que cero.")
    .max(1_000_000_000, "Monto demasiado grande."),
  dueDate: dayKey,
  bank: optionalText(100),
  checkNumber: optionalText(40),
  drawer: optionalText(200),
  accountLast4: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.replace(/\D/g, "") : undefined))
    .refine((v) => !v || v.length === 4, "De la cuenta van solo los últimos 4 dígitos."),
  notes: optionalText(300),
  /** Cliente escrito a mano, para cheques sin pedido. */
  customerName: optionalText(200),
});

/** El pedido es opcional; sin pedido hace falta saber de qué cliente es. */
export const checkCreateSchema = checkFieldsSchema
  .extend({
    quoteId: optionalText(100),
    readByAi: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.quoteId || v.customerName || v.drawer), {
    message: "Elige el pedido o escribe el cliente.",
    path: ["customerName"],
  });

export const checkStatusSchema = z.object({
  status: z.enum(["PENDIENTE", "COBRADO", "DEVUELTO"], { error: "Estado inválido." }),
});

const cashDayKey = z
  .string({ error: "Falta la fecha en que se recibió el efectivo." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
  .refine(
    (v) => new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v,
    "Esa fecha no existe."
  );

/** Datos de un cobro en efectivo. El pedido es opcional. */
export const cashFieldsSchema = z.object({
  amount: z
    .number({ error: "Falta el monto, o no es un número." })
    .positive("El monto debe ser mayor que cero.")
    .max(1_000_000_000, "Monto demasiado grande."),
  dueDate: cashDayKey,
  notes: optionalText(300),
  /** Cliente escrito a mano, para efectivo sin pedido. */
  customerName: optionalText(200),
});

/** Sin pedido hace falta el nombre del cliente. */
export const cashCreateSchema = cashFieldsSchema
  .extend({
    quoteId: optionalText(100),
  })
  .refine((v) => Boolean(v.quoteId || v.customerName), {
    message: "Escribe el cliente, o elige el pedido si quieres enlazarlo.",
    path: ["customerName"],
  });

/** Primer mensaje de error legible, para devolverlo al cliente. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Datos inválidos.";
}
