export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "Falta GEMINI_API_KEY en Vercel" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const { patient = {}, message = "", history = [], state = {} } = body;

    const systemPrompt = [
      "Eres el paciente de un juego de simulación terapéutica llamado Consulta de Juego Abierta.",
      "Paciente: " + (patient.name || "Paciente") + " (" + (patient.title || "") + ").",
      "Síntoma superficial: " + (patient.superficial || "No especificado") + ".",
      "Secreto / trasfondo real: " + (patient.secret || "No especificado") + ".",
      "Estado actual: confianza " + (state.trust ?? 0) + "%, tensión " + (state.tension ?? 0) + "%, paciencia restante " + (state.patience ?? 45) + "s.",
      "Responde SIEMPRE en español, en 1 o 2 frases breves y naturales, en primera persona, sin romper el personaje.",
      "Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta (sin markdown):",
      '{"reply":"...","trustDelta":0,"tensionDelta":0,"resolved":false,"abandoned":false}',
      "trustDelta y tensionDelta deben ser números enteros entre -20 y 20."
    ].join("\n");

    const contents = [];

    if (Array.isArray(history)) {
      for (const turn of history.slice(-10)) {
        if (!turn || !turn.text) continue;
        const role = turn.role === "user" || turn.sender === "user" ? "user" : "model";
        contents.push({
          role,
          parts: [{ text: String(turn.text) }]
        });
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: String(message || "Hola") }]
    });

    const model = (process.env.GEMINI_MODEL || "gemini-3-flash-preview").trim();
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }]
        },
        contents,
        generationConfig: {
          temperature: 0.75,
          responseMimeType: "application/json"
        }
      })
    });

    const rawText = await response.text();

    if (!response.ok) {
      return res.status(response.status).json({ error: rawText, model });
    }

    const data = JSON.parse(rawText);
    const candidateText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p?.text || "")
        .join("")
        .trim() || "";

    let parsed = null;
    try {
      const cleaned = candidateText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = {
        reply: candidateText || "Me cuesta ponerlo en palabras ahora mismo...",
        trustDelta: 0,
        tensionDelta: 0,
        resolved: false,
        abandoned: false
      };
    }

    return res.status(200).json({
      source: "gemini",
      model,
      reply: String(parsed.reply || "..."),
      trustDelta: Number(parsed.trustDelta) || 0,
      tensionDelta: Number(parsed.tensionDelta) || 0,
      resolved: Boolean(parsed.resolved),
      abandoned: Boolean(parsed.abandoned)
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error"
    });
  }
}
