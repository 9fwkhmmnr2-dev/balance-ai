"use client";

import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";

const logo = "/finance-track-logo.svg";

const css = "html{scroll-padding-top:calc(20px + env(safe-area-inset-top));scroll-padding-bottom:calc(90px + env(safe-area-inset-bottom))}.welcome{min-height:100svh;padding-top:env(safe-area-inset-top);padding-bottom:calc(96px + env(safe-area-inset-bottom));background:radial-gradient(ellipse at 72% 12%,rgba(113,87,151,.16),transparent 32%),radial-gradient(ellipse at 10% 36%,rgba(198,168,109,.10),transparent 32%),#090b0f;color:#f3f0e9;overflow:hidden}.welcome-shell{width:min(1160px,calc(100% - 48px));margin:auto}.welcome-nav{height:88px;display:flex;align-items:center;justify-content:flex-start;border-bottom:1px solid rgba(255,255,255,.07);background:transparent;position:relative;z-index:2}.welcome-logo{display:block;width:174px;height:88px;object-fit:contain;object-position:left center;flex:0 0 auto}.welcome-hero{display:block;padding:62px 0 58px;max-width:850px}.welcome-kicker{display:inline-flex;align-items:center;gap:9px;color:#d7bd88;font-size:9px;font-weight:800;letter-spacing:1.5px;margin-bottom:15px}.welcome-kicker:before{content:'';width:20px;height:1px;background:#c6a86d}.welcome-copy h1{font-family:Manrope,sans-serif;font-size:clamp(42px,6vw,68px);line-height:1.04;letter-spacing:-2.8px;font-weight:800;max-width:780px}.welcome-copy h1 span{background:linear-gradient(100deg,#f0d9a0,#bca0d7);-webkit-background-clip:text;background-clip:text;color:transparent}.welcome-description{max-width:650px;margin-top:18px;color:#b2b0b5;font-size:16px;line-height:1.7}.welcome-actions{display:flex;gap:11px;flex-wrap:wrap;margin-top:24px}.welcome-trust{margin-top:18px;color:#96939c;font-size:12px;line-height:1.5;max-width:500px}.welcome-trust i{display:inline-block;width:13px;height:1px;margin:0 7px 3px 0;background:#c6a86d}.welcome-button{min-height:48px;min-width:142px;display:inline-flex;align-items:center;justify-content:center;padding:0 20px;border-radius:10px;font-size:12px;font-weight:800;transition:transform .2s}.welcome-button:hover{transform:translateY(-2px)}.welcome-button-primary{background:linear-gradient(110deg,#d8bd83,#b9a0d3);color:#17141b;box-shadow:0 9px 30px rgba(190,160,111,.17)}.welcome-button-secondary{border:1px solid #484751;background:rgba(255,255,255,.025);color:#e8e5df}.welcome-preview-wrap{display:none}.welcome-preview-glow{position:absolute;inset:10% 8%;background:rgba(183,145,99,.14);filter:blur(55px);pointer-events:none}.welcome-preview{position:relative;padding:17px;border:1px solid #37343d;border-radius:17px;background:linear-gradient(145deg,rgba(29,30,37,.98),rgba(16,18,23,.98));box-shadow:0 22px 70px rgba(0,0,0,.4)}.welcome-preview-top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:13px}.welcome-preview-top strong{font-size:12px}.welcome-demo{padding:5px 7px;border:1px solid #514632;border-radius:20px;color:#d9bf8c;font-size:7px;font-weight:800;letter-spacing:.8px}.welcome-health{display:grid;grid-template-columns:98px 1fr;align-items:center;gap:14px;padding:12px;border:1px solid #343640;border-radius:12px;background:#14171d}.welcome-ring{width:94px;height:94px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(#d3b777 0 78%,#a98cc9 78% 92%,#34323a 92% 100%);position:relative}.welcome-ring:before{content:'';position:absolute;inset:6px;border-radius:50%;background:#17191f}.welcome-ring-inner{position:relative;text-align:center}.welcome-ring-inner strong{display:block;font-family:Manrope,sans-serif;font-size:27px;line-height:1}.welcome-ring-inner span{font-size:9px;color:#a8a5ad}.welcome-health-copy small{display:block;color:#a9a6ae;font-size:9px;margin-bottom:6px}.welcome-health-copy strong{font-size:15px}.welcome-health-copy p{font-size:10px;line-height:1.45;color:#96939c;margin-top:5px}.welcome-vera{margin-top:10px;padding:12px 14px;border:1px solid #4a3e55;border-radius:12px;background:linear-gradient(120deg,rgba(90,68,111,.23),rgba(26,25,34,.78))}.welcome-vera-head{display:flex;align-items:center;gap:8px;margin-bottom:7px}.welcome-vera-orb{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(140deg,#c9a66b,#a88bc8);color:#18151c;font-size:11px;font-weight:900}.welcome-vera-head strong{font-size:10px;letter-spacing:.5px}.welcome-vera-head span{margin-left:auto;color:#bca5d3;font-size:7px;font-weight:800;letter-spacing:.8px}.welcome-vera p{font-size:10px;line-height:1.55;color:#c4c0c9}.welcome-vera p b{color:#e2c78f}.welcome-preview-foot{display:flex;justify-content:space-between;gap:10px;margin-top:9px;color:#777780;font-size:8px}.welcome-features{padding:20px 0 28px;border-top:1px solid rgba(255,255,255,.07)}.welcome-section-heading{text-align:center;margin-bottom:15px}.welcome-section-heading small{color:#b99b68;font-size:8px;font-weight:800;letter-spacing:1.5px}.welcome-section-heading h2{margin-top:6px;font-family:Manrope,sans-serif;font-size:clamp(21px,3vw,27px);letter-spacing:-.7px}.welcome-feature-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.welcome-feature{display:flex;flex-direction:column;align-items:flex-start;gap:13px;padding:23px 21px;border:1px solid #353640;border-radius:15px;background:linear-gradient(145deg,#191b22,#111318);min-width:0;min-height:178px;box-shadow:0 12px 32px rgba(0,0,0,.16)}.welcome-feature-index{flex:0 0 auto;color:#d1b77f;font-size:10px;font-weight:800;letter-spacing:1px}.welcome-feature h3{font-size:15px;line-height:1.4;max-width:230px}.welcome-feature p{display:block;margin-top:auto;color:#a5a2ac;font-size:11px;line-height:1.55}.welcome-bottom{display:none}.welcome-bottom h2{font-size:19px;letter-spacing:-.4px}.welcome-bottom p{margin-top:7px;color:#aaa6b0;font-size:12px;line-height:1.5}.welcome-bottom .welcome-login{color:#d5bd8c;font-size:11px;margin-left:0;text-decoration:underline;text-underline-offset:3px}.welcome-footer{padding:0 0 20px;text-align:center;color:#686771;font-size:9px}.welcome-loading{min-height:100vh;display:grid;place-items:center;background:#090b0f;color:#b9a276;font-size:12px;letter-spacing:1px}@media(max-width:850px){.welcome-hero{padding:42px 0 38px}.welcome-copy h1{max-width:680px}}@media(max-width:620px){.welcome-shell{width:calc(100% - 32px)}.welcome-nav{height:82px}.welcome-logo{width:158px;height:82px}.welcome-hero{padding:35px 0 30px;gap:20px}.welcome-kicker{font-size:8px;letter-spacing:1.1px;margin-bottom:12px}.welcome-copy h1{font-size:clamp(36px,10.5vw,46px);letter-spacing:-1.7px}.welcome-description{font-size:14px;line-height:1.6;margin-top:14px}.welcome-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:20px}.welcome-button{min-height:46px;min-width:0;padding:0 18px;font-size:11px}.welcome-preview{display:none}.welcome-preview-top{margin-bottom:10px}.welcome-preview-top strong{font-size:11px}.welcome-health{grid-template-columns:84px 1fr;padding:10px;gap:10px}.welcome-ring{width:80px;height:80px}.welcome-ring-inner strong{font-size:23px}.welcome-health-copy strong{font-size:13px}.welcome-health-copy p{font-size:9px}.welcome-vera{padding:10px 11px}.welcome-preview-foot{font-size:7px}.welcome-features{padding:15px 0 18px}.welcome-section-heading{margin-bottom:10px}.welcome-section-heading h2{font-size:21px}.welcome-feature-grid{grid-template-columns:1fr;gap:10px}.welcome-feature{padding:17px 16px;gap:9px;min-height:0}.welcome-feature-index{width:37px}.welcome-feature h3{font-size:14px}.welcome-bottom{display:none}.welcome-bottom h2{font-size:17px}.welcome-bottom .welcome-button{width:100%}.welcome-bottom .welcome-login{display:inline-block;margin:10px 0 0;font-size:11px}}";

function WelcomePage() {
  return (
    <main className="welcome">
      <style>{css}</style>
      <div className="welcome-shell">
        <header className="welcome-nav">
          <img className="welcome-logo" src={logo} alt="FINANCE.TRACK" />
        </header>

        <section className="welcome-hero">
          <div className="welcome-copy">
            <p className="welcome-kicker">INTELIGENCIA FINANCIERA PERSONAL Y DE NEGOCIO</p>
            <h1>Tu dinero, con <span>dirección.</span></h1>
            <p className="welcome-description">Controlá tus finanzas, medí tu salud financiera y tomá mejores decisiones con VERA.</p>
            <p className="welcome-trust"><i /> Un solo lugar para entender y organizar tu dinero.</p>
            <div className="welcome-actions">
              <a className="welcome-button welcome-button-primary" href="/login?mode=register">Crear cuenta</a>
              <a className="welcome-button welcome-button-secondary" href="/login">Iniciar sesión</a>
            </div>
          </div>
        </section>

        <section className="welcome-features">
          <div className="welcome-section-heading">
            <small>MÁS CLARIDAD. MEJORES DECISIONES.</small>
            <h2>Todo lo importante, conectado.</h2>
          </div>
          <div className="welcome-feature-grid">
            <article className="welcome-feature"><span className="welcome-feature-index">01 / CONTROL</span><h3>Diagnóstico financiero actualizado</h3><p>Entendé tu situación con una lectura clara de ingresos, gastos, saldos y evolución.</p></article>
            <article className="welcome-feature"><span className="welcome-feature-index">02 / ORGANIZACIÓN</span><h3>Personal o Negocio en un toque</h3><p>Mantené separadas tus finanzas personales y las de tu actividad o proyecto.</p></article>
            <article className="welcome-feature"><span className="welcome-feature-index">03 / INTELIGENCIA</span><h3>Análisis inteligente con VERA</h3><p>Convertí tus datos financieros en información útil para planificar mejor.</p></article>
          </div>
        </section>

        <footer className="welcome-footer">FINANCE.TRACK · Entendé tu dinero.</footer>
      </div>
    </main>
  );
}

export default function PublicHomeGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    const welcomeSeenKey = "finance-track-public-welcome-seen-v1";

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || event === "INITIAL_SESSION") return;

      if (session) {
        setAuthenticated(true);
        setReady(true);
        return;
      }

      if (event === "SIGNED_OUT" && window.location.pathname === "/") {
        window.location.replace("/login");
      }
    });

    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;

      if (data.session) {
        setAuthenticated(true);
        setReady(true);
        return;
      }

      let hasSeenWelcome = false;
      try {
        hasSeenWelcome = window.localStorage.getItem(welcomeSeenKey) === "1";
      } catch {
        // Si el navegador bloquea el almacenamiento, priorizamos mostrar el acceso público.
      }

      if (hasSeenWelcome) {
        window.location.replace("/login");
        return;
      }

      try {
        window.localStorage.setItem(welcomeSeenKey, "1");
      } catch {
        // La bienvenida seguirá funcionando aunque no se pueda persistir la visita.
      }

      setReady(true);
    }).catch(() => {
      if (active) setReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!ready) return <div className="welcome-loading">FINANCE.TRACK</div>;
  return authenticated ? <>{children}</> : <WelcomePage />;
}
