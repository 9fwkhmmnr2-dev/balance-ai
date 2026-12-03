"use client";

import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function LogoutButton() {
  const router = useRouter();

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <button onClick={handleLogout} style={{ background: "#211A2D", color: "#C8A96B", border: "1px solid #6E5D3C", borderRadius: 10, padding: "11px 16px", fontWeight: 700, cursor: "pointer" }}>
      Cerrar sesión
    </button>
  );
}
