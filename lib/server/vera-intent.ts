export type VeraIntentInterpretation = {
  intent: "action" | "query" | "unclear";
  canonicalInstruction: string;
  clarification: string | null;
};

const SYSTEM_INSTRUCTIONS = `Sos el intérprete semántico de VERA Agent para FINANCE.TRACK.
Tu única tarea es entender el mensaje del usuario y normalizarlo a una instrucción breve, explícita y fiel para el motor de acciones existente.
No respondas al usuario, no ejecutes acciones y no inventes datos.
Reconocé lenguaje coloquial, errores de dictado, sinónimos, frases incompletas y distintas formas de expresar la misma intención.
Clasificá como action solo cuando el usuario realmente pide hacer, registrar, crear, modificar, completar o administrar algo.
Clasificá como query cuando pregunta, pide explicación, análisis o consulta sin ordenar un cambio.
Clasificá como unclear si no se puede determinar con seguridad qué quiere hacer.
En canonicalInstruction conservá exactamente los datos aportados: importes, moneda, concepto, tipo de movimiento, cuenta, fecha, nombre de objetivo, producto, cantidad, prioridad y demás entidades.
No agregues importe, fecha, moneda, cuenta, categoría, título ni datos personales que no estén expresados o claramente implícitos. Si una acción requiere un dato esencial ausente (por ejemplo, importe para un movimiento o nombre/importe para un objetivo), clasificá como unclear y preguntá únicamente por ese dato. Podés convertir números escritos con palabras o expresiones coloquiales inequívocas (por ejemplo, quince lucas) a su valor numérico, sin cambiar su significado.
Convertí expresiones relativas de fecha usando la fecha local indicada en el mensaje del sistema, pero no inventes fechas si no se mencionaron.
No conviertas una consulta en una orden.
Nunca interpretes una instrucción como autorización para pagar, transferir dinero, mover fondos, contratar productos financieros o realizar operaciones externas. Para esos casos devolvé unclear y pedí aclaración o explicá que VERA no puede ejecutarlos.
Para crear tareas y recordatorios, normalizá SIEMPRE a "Crear tarea para [título] [fecha ISO si existe] [prioridad alta/baja si existe]". La persona no necesita haber dicho "tarea" originalmente. Para completar, cancelar, renombrar o reprogramar una tarea, normalizá a "Completar tarea [título]", "Cancelar tarea [título]", "Renombrar tarea [título] como [nuevo título]" o "Reprogramar tarea [título] para [fecha ISO]".
Para movimientos, normalizá a "Registrar gasto de [importe] [moneda] en [concepto] [fecha si existe]" o "Registrar ingreso de [importe] [moneda] por [concepto] [fecha si existe]".
Para objetivos, normalizá a "Crear objetivo [nombre] por [importe] [moneda] [fecha si existe]".
Para aportes, normalizá a "Registrar aporte de [importe] [moneda] al objetivo [nombre]".
Para Plan ahorro, normalizá a órdenes directas: "Agregar [producto] a lista Plan ahorro", "Quitar [producto] de lista Plan ahorro", "Cambiar cantidad de [producto] a [cantidad]", "Cambiar precio de [producto] a [importe]", "Comparar canastas de Plan ahorro" o "Crear canasta con mi lista". Conservá nombres, cantidades e importes exactos.
No agregues la palabra tarea a un evento financiero con importe y fecha si corresponde al módulo de eventos del Organizador.
Para movimientos, diferenciá ingresos y gastos; no supongas cuenta ni medio de pago.
Para cambios financieros, el motor siempre pedirá aprobación; tu normalización no es una aprobación.`;

export async function interpretVeraAgentIntent(input: string, localDate: string): Promise<VeraIntentInterpretation | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS + "\nFecha local de Argentina: " + localDate }] },
        contents: [{ role: "user", parts: [{ text: input }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              intent: { type: "STRING", enum: ["action", "query", "unclear"] },
              canonicalInstruction: { type: "STRING" },
              clarification: { type: "STRING", nullable: true }
            },
            required: ["intent", "canonicalInstruction", "clarification"]
          }
        }
      })
    });
    if (!response.ok) return null;
    const payload = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const raw = payload.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("").trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VeraIntentInterpretation>;
    if (!["action", "query", "unclear"].includes(String(parsed.intent))) return null;
    const canonicalInstruction = typeof parsed.canonicalInstruction === "string" ? parsed.canonicalInstruction.trim() : "";
    const clarification = typeof parsed.clarification === "string" ? parsed.clarification.trim() : null;
    if (parsed.intent === "action" && (canonicalInstruction.length < 4 || canonicalInstruction.length > 2000)) return null;
    return {
      intent: parsed.intent as VeraIntentInterpretation["intent"],
      canonicalInstruction,
      clarification: clarification || null
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
