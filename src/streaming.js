export async function callGeminiStream(model, content, onChunk) {
  const stream = await model.generateContentStream({
    contents: [{ role: "user", parts: [{ text: content }] }],
  });

  let full = "";
  for await (const chunk of stream.stream) {
    const text = chunk.text();
    if (!text) continue;
    full += text;
    onChunk?.(text, full); // send both the piece and the full content
  }

  return full;
}
