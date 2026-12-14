import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { setCheckStatus } from "@/lib/checks";
import { checkStatusSchema, firstIssue } from "@/lib/validation";
import { publicErrorMessage } from "@/lib/api-error";

/** Marca un cheque como cobrado, devuelto o de nuevo por cobrar. */
export async function POST(
  req: Request,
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
  const body = await req.json().catch(() => null);
  const parsed = checkStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  }

  try {
    await setCheckStatus(id, parsed.data.status, {
      id: session.user.id,
      name: session.user.name,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, status } = publicErrorMessage(e);
    return NextResponse.json({ error: message }, { status });
  }
}
