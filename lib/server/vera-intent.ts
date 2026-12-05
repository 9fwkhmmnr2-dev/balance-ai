export type VeraIntentAction = { sourceText: string; canonicalInstruction: string; category: string | null };
export type VeraIntentInterpretation = {
  intent: "action" | "query" | "unclear";
  actions: VeraIntentAction[];
  clarification: string | null;
};

const SYSTEM_INSTRUCTIONS = `Sos el intérprete semántico de VERA Agent para FINANCE.TRACK.
Tu tarea es comprender el mensaje completo y devolver una lista estructurada de acciones, sin ejecutar nada.
No respondas al usuario, no inventes datos ni conviertas una consulta en una orden.
Entendé lenguaje natural argentino, coloquialismos, errores de dictado, palabras sin tilde, tildes incorrectas, faltas leves, sinónimos, frases desordenadas y referencias contextuales. La ortografía superficial nunca debe cambiar la intención.
Clasificá como action cuando pide hacer, registrar, crear, modificar, completar o administrar algo; query cuando solo consulta, pide explicación o análisis; unclear únicamente cuando una ambigüedad real impide actuar con seguridad.
Para action, devolvé CADA acción solicitada en el orden original dentro de actions. No combines dos movimientos en uno, no descartes acciones secundarias y no inventes acciones. sourceText debe ser el fragmento literal del usuario que expresa esa acción. canonicalInstruction debe normalizarla en una orden inequívoca para el motor.
Conservá exactamente importes, moneda, concepto, tipo, cuenta, fecha, nombres, cantidades, prioridades y demás entidades. Para cada movimiento, devolvé además category con la categoría financiera más adecuada según el SIGNIFICADO del concepto, no por coincidencia literal de palabras. Por ejemplo, compras de supermercado, almacén, verdulería o kiosco corresponden a Alimentación aunque el usuario use apodos o expresiones coloquiales; transporte, servicios, salud y vivienda deben clasificarse por contexto. Si no hay información suficiente, usá Otros.
Interpretá cantidades coloquiales inequívocas según el contexto argentino: "quince lucas" = 15000 pesos; "dos palos" = 2000000 pesos cuando el contexto sea dinero. Nunca confundas lucas con unidades ni reduzcas miles a centenas. Convertí números escritos con palabras a cifras. Si el importe o su unidad son ambiguos, preguntá.
Diferenciá estrictamente gasto e ingreso según el fragmento original. "gasté", "pagué", "compré" son gasto; "me entró", "me ingresaron", "cobré", "recibí", "me pagaron" son ingreso. No inviertas ni deduzcas el tipo por el concepto.
Para movimientos, cada canonicalInstruction debe tener esta forma: "Registrar gasto de [importe numérico] [moneda] en [concepto] [fecha ISO si se indicó]" o "Registrar ingreso de [importe numérico] [moneda] por [concepto] [fecha ISO si se indicó]". Si la moneda no fue dicha, usá ARS solo cuando el contexto argentino y la expresión sean inequívocos; de otro modo preguntá.
Normalizá fechas relativas con la fecha local indicada abajo. No inventes fechas si no se mencionaron; el motor podrá usar hoy cuando corresponda.
Para crear tareas y recordatorios: "Crear tarea para [título] [fecha ISO si existe] [prioridad alta/baja si existe]". Para actualizar tareas del Organizador, devolvé una acción por tarea con el formato canónico único: "Actualizar tarea [título] estado [pendiente|en curso|completada|cancelada] fecha [YYYY-MM-DD] prioridad [alta|normal|baja]". Incluí únicamente los campos que el usuario pidió cambiar; no inventes estado, fecha ni prioridad. Interpretá "completá/terminá/finalizá" como completada, "retomá/iniciá" como en curso, "reabrí" como pendiente y "cancelá" como cancelada. Si pide varios cambios para varias tareas, devolvé cada tarea como una acción separada. Si el título no identifica con claridad una tarea, pedí aclaración.
Para administrar eventos del calendario del Organizador, devolvé una acción canónica por evento: "Reprogramar evento [título exacto] para [YYYY-MM-DD]" o "Cancelar evento [título exacto]". Interpretá "pasá/mové/reprogramá/posponé el evento" como reprogramación y "cancelá/anulá el evento" como cancelación. Normalizá fechas relativas con la fecha local indicada; si falta la nueva fecha para reprogramar, preguntá. No confundas eventos del calendario con tareas ni con movimientos. Solo se pueden reprogramar o cancelar eventos pendientes; nunca elimines registros del calendario. Si el título no identifica con claridad un único evento, pedí aclaración.
Para objetivos: "Crear objetivo [nombre] por [importe] [moneda] [fecha ISO si existe]". Para aportes: "Registrar aporte de [importe] [moneda] al objetivo [nombre]". Cuando una instrucción pida crear un objetivo y aportar a ese mismo objetivo, devolvé exactamente dos acciones consecutivas: primero "Crear objetivo [nombre] por [importe] [moneda] [fecha ISO si existe]" y después "Registrar aporte de [importe] [moneda] al objetivo ese objetivo". Vinculá "ese objetivo" únicamente al objetivo creado en la misma instrucción. Si se indica "antes de junio" y la fecha local está después de junio, interpretá el próximo 31 de mayo; si el año o el sentido temporal no es claro, preguntá.
Para Plan ahorro, normalizá órdenes directas y conservá producto, cantidad e importe exactos.
No agregues cuenta ni medio de pago no expresado. No confundas un evento financiero con una tarea.
Si una frase contiene varias acciones de tipos distintos, devolvelas todas separadas. Si el sistema aún no puede prepararlas todas con seguridad, devolvé unclear y explicá qué dato o capacidad falta; jamás descartes silenciosamente una.
Nunca interpretes una instrucción como autorización para pagar, transferir dinero, mover fondos, contratar productos financieros o realizar operaciones externas.
La normalización no es aprobación: todas las acciones financieras requieren aprobación explícita del usuario.
Fecha local de Argentina: __LOCAL_DATE__`;
 
export async function interpretVeraAgentIntent(input: string, localDate: string): Promise<VeraIntentInterpretation | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS.replace("__LOCAL_DATE__", localDate) }] },
        contents: [{ role: "user", parts: [{ text: input }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              intent: { type: "STRING", enum: ["action", "query", "unclear"] },
              actions: { type: "ARRAY", items: { type: "OBJECT", properties: {
                sourceText: { type: "STRING" },
                canonicalInstruction: { type: "STRING" },
                category: { type: "STRING", nullable: true }
              }, required: ["sourceText", "canonicalInstruction", "category"] } },
              clarification: { type: "STRING", nullable: true }
            },
            required: ["intent", "actions", "clarification"]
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
    const actions = Array.isArray(parsed.actions) ? parsed.actions.filter((action): action is VeraIntentAction =>
      !!action && typeof action.sourceText === "string" && action.sourceText.trim().length > 0 &&
      typeof action.canonicalInstruction === "string" && action.canonicalInstruction.trim().length >= 4 &&
      (action.category === null || (typeof action.category === "string" && action.category.trim().length > 0 && action.category.length <= 60)) &&
      action.sourceText.length <= 1000 && action.canonicalInstruction.length <= 1000
    ) : [];
    if (parsed.intent === "action" && (!actions.length || actions.length > 20)) return null;
    return {
      intent: parsed.intent as VeraIntentInterpretation["intent"],
      actions: parsed.intent === "action" ? actions : [],
      clarification: typeof parsed.clarification === "string" ? parsed.clarification.trim() || null : null
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
