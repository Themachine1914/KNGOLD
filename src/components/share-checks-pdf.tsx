"use client";

import { useRef, useState } from "react";
import { Button } from "./ui";

type Prepared = { path: string; file: File; expiresAt: number };

function canShareFile(file: File): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  );
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Botones para la relación de cobros en PDF: abrirla para imprimir, o
 * compartirla (WhatsApp, correo, guardar) con la hoja de compartir del teléfono.
 * Usa el mismo filtro que se ve en pantalla.
 */
export function ShareChecksPdf({
  path,
  filename,
  empty = false,
}: {
  path: string;
  filename: string;
  empty?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [hint, setHint] = useState("");
  const prepared = useRef<Prepared | null>(null);

  async function share(file: File): Promise<boolean> {
    try {
      await navigator.share({ files: [file] });
      setHint("");
      prepared.current = null;
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        setHint("");
        return true;
      }
      return false;
    }
  }

  async function onShare() {
    setHint("");
    const ready = prepared.current;
    if (ready && ready.path === path && ready.expiresAt > Date.now()) {
      if (await share(ready.file)) return;
    }

    setLoading(true);
    try {
      const res = await fetch(path, { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error("pdf");
      const blob = await res.blob();
      const file = new File([blob], filename, { type: "application/pdf", lastModified: Date.now() });

      if (canShareFile(file)) {
        if (await share(file)) return;
        // El teléfono a veces pide otro toque después de preparar el archivo.
        prepared.current = { path, file, expiresAt: Date.now() + 10 * 60 * 1000 };
        setHint("PDF listo. Toca Compartir otra vez para enviarlo.");
        return;
      }

      download(file);
      setHint("Se descargó el PDF. Puedes enviarlo desde tus descargas.");
    } catch {
      setHint("No se pudo preparar el PDF. Intenta otra vez.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mb-4">
      <div className="grid grid-cols-2 gap-2">
        <a
          href={path}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-white px-4 py-3 text-sm font-semibold text-ink"
        >
          Imprimir PDF
        </a>
        <Button type="button" variant="secondary" loading={loading} onClick={onShare}>
          {loading ? "Preparando…" : "Compartir PDF"}
        </Button>
      </div>
      {empty ? (
        <p className="mt-1 text-center text-xs text-muted">No hay cheques en este periodo; el PDF saldrá vacío.</p>
      ) : null}
      {hint ? <p className="mt-1 text-center text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
