import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { gatewayToken, readCheckImage } from "@/lib/check-reader";

/** Tope de la foto ya comprimida en el navegador. */
const MAX_UPLOAD = 2_000_000;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

/** Lecturas por usuario por hora, para que nadie gaste la IA sin control. */
const HOURLY_LIMIT = 120;
const reads = new Map<string, number[]>();

function underLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (reads.get(userId) || []).filter((t) => now - t < 3_600_000);
  if (recent.length >= HOURLY_LIMIT) {
    reads.set(userId, recent);
    return false;
  }
  recent.push(now);
  reads.set(userId, recent);
  return true;
}

export const maxDuration = 60;

/**
 * Lee la foto de un cheque y devuelve los datos para que la persona los
 * revise. La foto no se guarda.
 */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!canManageChecks(session.user.role)) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  if (!underLimit(session.user.id)) {
    return NextResponse.json(
      { error: "Demasiadas lecturas seguidas. Espera un rato o escribe los datos a mano." },
      { status: 429 }
    );
  }

  const token = gatewayToken(req.headers.get("x-vercel-oidc-token"));
  if (!token) {
    return NextResponse.json(
      { error: "El lector de cheques no está configurado. Escribe los datos a mano." },
      { status: 503 }
    );
  }

  try {
    const form = await req.formData();
    const file = form.get("photo");
    if (!file || typeof file !== "object" || !("arrayBuffer" in file)) {
      return NextResponse.json({ error: "Falta la foto del cheque." }, { status: 400 });
    }
    const f = file as File;
    if (f.size === 0) {
      return NextResponse.json({ error: "La foto está vacía." }, { status: 400 });
    }
    if (f.size > MAX_UPLOAD) {
      return NextResponse.json({ error: "La foto es muy pesada." }, { status: 400 });
    }
    const contentType = f.type || "image/jpeg";
    if (!ALLOWED.includes(contentType)) {
      return NextResponse.json({ error: "Usa una foto JPG, PNG o WebP." }, { status: 400 });
    }

    const base64 = Buffer.from(await f.arrayBuffer()).toString("base64");
    const reading = await readCheckImage({ base64, contentType, token });
    return NextResponse.json({ ok: true, reading });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "No se pudo leer el cheque." },
      { status: 502 }
    );
  }
}
