import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { Card } from "@/components/ui";

function Paso({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold text-sm font-semibold text-ink">
        {n}
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="font-semibold text-ink">{titulo}</p>
        <div className="mt-0.5 space-y-1 text-sm text-muted">{children}</div>
      </div>
    </li>
  );
}

/** Guía corta para que el equipo de KN Gold use los cobros solo. */
export default async function CobrosGuidePage() {
  const session = await auth();
  if (!canManageChecks(session!.user.role)) redirect("/dashboard");

  return (
    <div>
      <Link
        href="/cobros"
        prefetch={false}
        className="mb-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold text-ink ring-1 ring-border"
      >
        <span aria-hidden>←</span>
        Volver a cobros
      </Link>

      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Guía de cobros</h1>
        <p className="mt-1 text-sm text-muted">
          Cada factura a crédito puede tener cheques de garantía o un cobro en efectivo, no las dos
          cosas. El sistema los ordena por fecha para que sepas cuánto entra cada día.
        </p>
      </header>

      <div className="space-y-3">
        <Card>
          <p className="mb-3 font-semibold text-ink">Registrar los cheques de una factura</p>
          <ol className="space-y-4">
            <Paso n={1} titulo="Abre la factura o ve a Cobros">
              <p>
                En el pedido facturado baja hasta “Cheques de garantía” y toca{" "}
                <b>Agregar cheque</b>. También puedes entrar por <b>Cobros → Agregar cheque</b> y
                buscar la factura por número o cliente.
              </p>
              <p className="mt-1">
                Enlazar el pedido es opcional. Si no lo eliges, escribe el nombre del cliente y el
                cheque se guarda igual en la proyección.
              </p>
            </Paso>
            <Paso n={2} titulo="Toma la foto del cheque">
              <p>
                De frente, con buena luz, sin sombras y con el cheque completo. La IA lee la fecha,
                el monto, el banco, el número de cheque y quién lo gira.
              </p>
              <p>Si no tienes la foto, toca “Escribir los datos a mano”.</p>
            </Paso>
            <Paso n={3} titulo="Revisa con la foto a la vista">
              <p>
                La foto queda arriba mientras revisas. Tócala para verla en grande. Todo se puede
                corregir.
              </p>
              <p>
                Lo que sale en <span className="rounded bg-warn/15 px-1 text-ink">amarillo</span> no
                se leyó con seguridad: compáralo con la foto y toca <b>Está bien</b>, o corrígelo.
                No se puede guardar hasta revisar todo lo amarillo.
              </p>
            </Paso>
            <Paso n={4} titulo="Confirma la fecha y el monto">
              <p>
                La fecha va como en República Dominicana: día/mes/año. Debajo de la fecha el sistema
                la escribe completa (por ejemplo, “viernes 5 de marzo de 2027”) para que no se
                confunda el día con el mes.
              </p>
              <p>
                Debajo del monto aparece el monto en letras que leyó del cheque. Si no coinciden,
                manda lo que diga en letras y corrige el número.
              </p>
            </Paso>
            <Paso n={5} titulo="Aprueba y sigue con el próximo">
              <p>
                Toca <b>Aprobar y guardar cheque</b>. El formulario queda listo para el siguiente
                cheque de la misma factura (normalmente son 3: a 30, 60 y 90 días).
              </p>
              <p>En la factura verás cuánto cubren los cheques y cuánto falta.</p>
            </Paso>
          </ol>
        </Card>

        <Card>
          <p className="mb-3 font-semibold text-ink">Registrar efectivo</p>
          <ol className="space-y-4">
            <Paso n={1} titulo="Entra por Cobros">
              <p>
                Toca <b>Agregar efectivo</b>. Lo habitual es anotarlo sin pedido: escribe el
                cliente, el monto y el día en que lo recibiste.
              </p>
              <p className="mt-1">
                Si quieres, puedes enlazar un pedido. Esa factura no puede tener cheques: el
                efectivo y los cheques no se mezclan.
              </p>
            </Paso>
            <Paso n={2} titulo="Pon la fecha real">
              <p>
                El efectivo suele llegar los lunes, pero la fecha no es fija. Se pone el día en
                que se recibió. No se deja para una fecha futura.
              </p>
            </Paso>
            <Paso n={3} titulo="Guarda">
              <p>
                Toca <b>Guardar efectivo</b>. Queda cobrado de una vez, porque el dinero ya está
                en caja. Sale en la proyección de ese día, junto a los cheques.
              </p>
            </Paso>
          </ol>
        </Card>

        <Card>
          <p className="mb-3 font-semibold text-ink">Ver cuánto vas a cobrar</p>
          <ol className="space-y-4">
            <Paso n={1} titulo="Elige el periodo">
              <p>
                En <b>Cobros</b> escoge <b>Día</b>, <b>Semana</b> o <b>Mes</b> y muévete con las
                flechas ‹ ›. Con <b>Rango</b> pones la fecha desde y hasta que quieras.
              </p>
            </Paso>
            <Paso n={2} titulo="Mira el total y el detalle por día">
              <p>
                Arriba sale el total del periodo. Abajo, cada día con su subtotal y los cobros de
                ese día.
              </p>
            </Paso>
            <Paso n={3} titulo="Filtra por estado">
              <p>
                Toca <b>Por cobrar</b>, <b>Cobrado</b> o <b>Devuelto</b> para ver solo esos. Tócalo
                otra vez para ver todos.
              </p>
            </Paso>
          </ol>
        </Card>

        <Card>
          <p className="mb-3 font-semibold text-ink">Cuando depositas o te devuelven un cheque</p>
          <ol className="space-y-4">
            <Paso n={1} titulo="Toca el cheque">
              <p>Se abre con sus datos y los botones.</p>
            </Paso>
            <Paso n={2} titulo="Márcalo">
              <p>
                <b>Marcar cobrado</b> cuando el banco lo pagó. <b>Marcar devuelto</b> si rebotó. Si
                te equivocas, <b>Volver a por cobrar</b>.
              </p>
            </Paso>
            <Paso n={3} titulo="Revisa los vencidos">
              <p>
                Los cheques cuya fecha ya pasó y siguen sin marcar salen arriba en amarillo como
                “vencidos”. Márcalos para que la proyección quede al día.
              </p>
            </Paso>
          </ol>
        </Card>

        <Card>
          <p className="mb-3 font-semibold text-ink">Historial: quién hizo qué</p>
          <ol className="space-y-4">
            <Paso n={1} titulo="Abre el historial">
              <p>
                En <b>Cobros</b>, arriba a la derecha, toca <b>Historial</b>. Solo lo ven el dueño
                y el administrador.
              </p>
            </Paso>
            <Paso n={2} titulo="Elige las fechas">
              <p>
                Sale cada cheque o efectivo registrado, corregido, marcado o borrado, con
                quién lo hizo y a qué hora.
              </p>
            </Paso>
            <Paso n={3} titulo="Revisa los cambios">
              <p>
                Si se corrigió un dato, ves cómo estaba y cómo quedó. Si se borró un cheque, ves
                todos los datos que tenía. El historial no se puede editar ni borrar.
              </p>
            </Paso>
          </ol>
        </Card>

        <Card>
          <p className="mb-3 font-semibold text-ink">Imprimir o compartir la relación</p>
          <ol className="space-y-4">
            <Paso n={1} titulo="Elige lo que quieres ver">
              <p>
                En <b>Cobros</b>, escoge día, semana, mes o rango, y si quieres solo por cobrar,
                cobrados o devueltos. El PDF sale con ese mismo filtro.
              </p>
            </Paso>
            <Paso n={2} titulo="Imprimir">
              <p>
                Toca <b>Imprimir PDF</b>. Se abre la relación con el total, el resumen por estado y
                cada cobro por fecha. Desde ahí la imprimes o la guardas.
              </p>
            </Paso>
            <Paso n={3} titulo="Compartir">
              <p>
                Toca <b>Compartir PDF</b> y elige WhatsApp, correo o donde lo quieras mandar. Si el
                teléfono dice que está listo, toca <b>Compartir PDF</b> otra vez.
              </p>
            </Paso>
          </ol>
        </Card>

        <Card className="text-sm text-muted">
          <p className="font-semibold text-ink">Datos del cheque</p>
          <p className="mt-1">
            La foto solo se usa para leer los datos y no se guarda. De la cuenta bancaria se guardan
            solo los últimos 4 dígitos. Si una factura se anula, sus cheques dejan de contar en los
            totales.
          </p>
        </Card>
      </div>
    </div>
  );
}
