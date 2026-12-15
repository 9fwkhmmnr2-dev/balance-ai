"use client";
import { useEffect, useState } from "react";
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }> };
export default function PwaInstall() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [showIosHelp, setShowIosHelp] = useState(false);
  useEffect(() => {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setIos(isIos); setInstalled(standalone);
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); setShowIosHelp(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch((error) => console.error("No se pudo registrar el service worker.", error));
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  async function install() {
    if (!installPrompt) { if (ios) setShowIosHelp((value) => !value); return; }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setInstallPrompt(null);
  }
  return <section className="card" style={{ marginBottom: 20 }}>
    <h2 className="section-title">Instalar FINANCE.TRACK</h2>
    <p className="card-note" style={{ marginBottom: 14 }}>Agregá FINANCE.TRACK a la pantalla de inicio para abrirlo como una aplicación.</p>
    {installed ? <p role="status" style={{ color: "#C8A96B", fontSize: 14, fontWeight: 600 }}>FINANCE.TRACK ya está instalado en este dispositivo.</p> : <>
      <button type="button" onClick={install} className="profile-edit-action" style={{ cursor: "pointer", border: "1px solid rgba(200,169,107,.55)", background: "rgba(200,169,107,.12)", color: "#E5D1A0", padding: "11px 16px", borderRadius: 10 }}>
        {installPrompt ? "Instalar aplicación" : ios ? "Cómo instalar en iPhone" : "Ver instrucciones de instalación"}
      </button>
      {showIosHelp && <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "rgba(200,169,107,.08)", border: "1px solid rgba(200,169,107,.2)" }}>
        <p style={{ fontSize: 13, lineHeight: 1.6, color: "#E5E1D8" }}>1. Abrí FINANCE.TRACK en Safari.<br />2. Tocá el botón Compartir.<br />3. Elegí “Agregar a pantalla de inicio”.<br />4. Confirmá con “Agregar”.</p>
      </div>}
      {!ios && !installPrompt && <p className="card-note" style={{ marginTop: 10 }}>Desde el menú del navegador también podés elegir “Instalar aplicación” o “Agregar a pantalla de inicio”.</p>}
    </>}
    <p className="card-note" style={{ marginTop: 12 }}>Tu cuenta y tus registros siguen sincronizados; la instalación no crea una copia separada de tus datos.</p>
  </section>;
}