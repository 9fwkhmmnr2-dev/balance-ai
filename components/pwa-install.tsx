"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export default function PwaInstall() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [isSafari, setIsSafari] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    const userAgent = navigator.userAgent;
    const isAppleMobile = /iphone|ipad|ipod/i.test(userAgent);
    const safari = /safari/i.test(userAgent) && !/crios|fxios|edgios|opios/i.test(userAgent);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

    setIos(isAppleMobile);
    setIsSafari(safari);
    setInstalled(standalone);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowInstructions(false);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((error) =>
        console.error("No se pudo registrar el service worker.", error)
      );
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (installed) return;

    // Android/Chromium: abre el diálogo nativo de instalación directamente.
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      setInstallPrompt(null);
      return;
    }

    // iOS no permite abrir programáticamente la hoja "Añadir a inicio".
    // Mostramos los pasos mínimos desde el mismo botón.
    setShowInstructions((visible) => !visible);
  }

  return (
    <section className="card" style={{ marginBottom: 20 }}>
      <h2 className="section-title">Instalar FINANCE.TRACK</h2>
      <p className="card-note" style={{ marginBottom: 14 }}>
        Agregá FINANCE.TRACK a la pantalla de inicio y abrilo como una aplicación.
      </p>

      {installed ? (
        <p role="status" style={{ color: "#C8A96B", fontSize: 14, fontWeight: 600 }}>
          FINANCE.TRACK ya está instalado en este dispositivo.
        </p>
      ) : (
        <>
          <button
            type="button"
            onClick={handleInstall}
            className="profile-edit-action"
            style={{
              cursor: "pointer",
              border: "1px solid rgba(200,169,107,.55)",
              background: "rgba(200,169,107,.12)",
              color: "#E5D1A0",
              padding: "11px 16px",
              borderRadius: 10
            }}
          >
            Instalar FINANCE.TRACK
          </button>

          {showInstructions && (
            <div
              style={{
                marginTop: 14,
                padding: 14,
                borderRadius: 12,
                background: "rgba(200,169,107,.08)",
                border: "1px solid rgba(200,169,107,.2)"
              }}
            >
              {ios ? (
                <>
                  {!isSafari && (
                    <p style={{ fontSize: 13, lineHeight: 1.6, color: "#E5E1D8", marginBottom: 8 }}>
                      Para instalarla, abrí esta página en Safari.
                    </p>
                  )}
                  <p style={{ fontSize: 13, lineHeight: 1.7, color: "#E5E1D8" }}>
                    1. Tocá Compartir en Safari.
                    <br />
                    2. Elegí “Agregar a pantalla de inicio”.
                    <br />
                    3. Confirmá tocando “Agregar”.
                  </p>
                </>
              ) : (
                <p style={{ fontSize: 13, lineHeight: 1.6, color: "#E5E1D8" }}>
                  Tu navegador todavía no habilitó la instalación directa. Abrí el menú del navegador y elegí “Instalar aplicación” o “Agregar a pantalla de inicio”.
                </p>
              )}
            </div>
          )}
        </>
      )}

      <p className="card-note" style={{ marginTop: 12 }}>
        El nombre FINANCE.TRACK ya está configurado. Tu cuenta y tus registros siguen sincronizados; la instalación no crea una copia separada de tus datos.
      </p>
    </section>
  );
}
