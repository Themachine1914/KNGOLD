import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { deleteCheck } from "@/lib/checks";
import { publicErrorMessage } from "@/lib/api-error";

/** Borra un cheque registrado por error. */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!canManageChecks(session.user.role)) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  const { id } = await params;
  try {
    await deleteCheck(id, { id: session.user.id, name: session.user.name });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, status } = publicErrorMessage(e);
    return NextResponse.json({ error: message }, { status });
  }
}
