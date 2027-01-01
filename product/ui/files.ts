import { unzipSync } from "fflate";
export async function extract(file: File) {
  if (file.size > 10000000) throw Error("Choose a file below 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const task = pdf.getDocument({
      data: bytes,
      useWorkerFetch: false,
      disableFontFace: true,
    });
    try {
      const doc = await task.promise;
      if (doc.numPages > 150) throw Error("Limit PDFs to 150 pages.");
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const data = await page.getTextContent();
        const body = data.items
          .map((x) => ("str" in x ? x.str + (x.hasEOL ? "\n" : " ") : ""))
          .join("")
          .trim();
        if (body) text += "Page " + i + "\n" + body + "\n";
        if (text.length > 200000)
          throw Error("Extracted text exceeds 200,000 characters.");
      }
    } finally {
      await task.destroy();
    }
  } else if (/\.docx$/i.test(file.name)) {
    const path = "word/document.xml";
    const zip = unzipSync(bytes, {
      filter: (x) => x.name === path && x.originalSize < 4000000,
    });
    if (!zip[path]) throw Error("Missing or oversized Word document.");
    const xml = new TextDecoder().decode(zip[path]);
    if (/<!DOCTYPE/i.test(xml)) throw Error("Unsupported Word document.");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    text = Array.from(doc.getElementsByTagNameNS("*", "p"), (p) =>
      Array.from(p.getElementsByTagNameNS("*", "t"), (t) => t.textContent).join(
        "",
      ),
    ).join("\n");
  } else text = new TextDecoder("utf8", { fatal: true }).decode(bytes);
  if (!text.trim())
    throw Error("No readable text. Scanned documents need OCR.");
  if (text.length > 200000)
    throw Error("Limit extracted text to 200,000 characters.");
  return text;
}
