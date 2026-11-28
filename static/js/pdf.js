// Tạo file PDF tối giản: mỗi trang là một ảnh JPEG phủ kín khổ A4 (không cần thư viện ngoài)
const A4 = [595.28, 841.89];                       // đơn vị point

const bytesOf = dataUrl => Uint8Array.from(atob(dataUrl.split(",")[1]), c => c.charCodeAt(0));

export function canvasesToPdf(canvases) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let length = 0;
  const push = d => { const b = typeof d === "string" ? enc.encode(d) : d; parts.push(b); length += b.length; };
  const obj = (id, dict, stream) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${dict}\n`);
    if (stream) { push("stream\n"); push(stream); push("\nendstream\n"); }
    push("endobj\n");
  };

  // 1 = catalog, 2 = danh sách trang, sau đó mỗi trang 3 đối tượng: trang, lệnh vẽ, ảnh
  const kids = canvases.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${canvases.length} /Kids [${kids}] >>`);
  canvases.forEach((cv, i) => {
    const page = 3 + i * 3, content = page + 1, image = page + 2;
    const draw = `q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /Im Do Q`;
    const jpg = bytesOf(cv.toDataURL("image/jpeg", 0.92));
    obj(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4[0]} ${A4[1]}] `
      + `/Resources << /XObject << /Im ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    obj(content, `<< /Length ${draw.length} >>`, draw);
    obj(image, `<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  });

  const total = 3 + canvases.length * 3, xref = length;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let id = 1; id < total; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}