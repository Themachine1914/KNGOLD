import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canManageChecks } from "@/lib/roles";
import { createCheck } from "@/lib/checks";
import { checkCreateSchema, firstIssue } from "@/lib/validation";
import { publicErrorMessage } from "@/lib/api-error";

/** Registra un cheque de garantía ya revisado. */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!canManageChecks(session.user.role)) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = checkCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  }

  try {
    const check = await createCheck(parsed.data, {
      id: session.user.id,
      name: session.user.name,
    });
    return NextResponse.json({ ok: true, check });
  } catch (e) {
    const { message, status } = publicErrorMessage(e);
    return NextResponse.json({ error: message }, { status });
  }
}
