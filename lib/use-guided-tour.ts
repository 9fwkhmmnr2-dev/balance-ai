"use client";

import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export function useGuidedTour(tourKey: string) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let active = true;

    async function initializeTour() {
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) return;

        const { data: existing, error: readError } = await supabase
          .from("guided_tour_completions")
          .select("tour_key")
          .eq("user_id", user.id)
          .eq("tour_key", tourKey)
          .maybeSingle();

        if (readError) throw readError;
        if (existing) return;

        const { error: insertError } = await supabase
          .from("guided_tour_completions")
          .insert({ user_id: user.id, tour_key: tourKey });

        // A concurrent tab may have recorded the same tour first.
        if (insertError && insertError.code !== "23505") throw insertError;
        if (active) setVisible(true);
      } catch (error) {
        // Fail closed: never show a tour again if its account-level status
        // cannot be checked safely.
        console.error("No se pudo verificar el estado del recorrido guiado.", error);
      }
    }

    void initializeTour();
    return () => { active = false; };
  }, [tourKey]);

  return [visible, setVisible] as const;
}
