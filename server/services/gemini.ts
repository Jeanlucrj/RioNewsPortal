import { GoogleGenerativeAI } from "@google/generative-ai";

export async function geminiJson(prompt: string, systemInstruction?: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("Gemini não configurado.");
  try {
    const model = new GoogleGenerativeAI(key).getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      systemInstruction,
      generationConfig: { responseMimeType: "application/json" },
    }, { timeout: 25000 });
    const result = await model.generateContent(prompt);
    const text = result.response.text().trim();
    if (!text) throw new Error();
    JSON.parse(text);
    return text;
  } catch (error: any) {
    // SDK errors can contain request details. Keep them out of logs and API responses.
    throw new Error("Gemini indisponível ou resposta inválida" +
      (typeof error?.status === "number" ? " (HTTP " + error.status + ")" : ""));
  }
}
