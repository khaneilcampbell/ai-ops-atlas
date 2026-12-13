import { describe, expect, it } from "vitest";
import { exampleDeck, exampleDocument, exampleWorkbook } from "./officeFiles";
import { signatureProblem, sniffBinary } from "./signatures";

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1]);

describe("file signatures", () => {
  it("accepts files whose first bytes match the type they claim", () => {
    expect(signatureProblem("application/pdf", enc("%PDF-1.7\n..."))).toBeNull();
    expect(signatureProblem("image/png", PNG)).toBeNull();
    expect(signatureProblem("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(signatureProblem("image/gif", enc("GIF89a..."))).toBeNull();
    expect(signatureProblem("image/webp", enc("RIFF\0\0\0\0WEBPVP8 "))).toBeNull();
    expect(signatureProblem("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", exampleWorkbook([{ name: "S", rows: [["a"]] }]))).toBeNull();
    expect(signatureProblem("application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=binary", exampleDocument([{ p: "x" }]))).toBeNull();
    expect(signatureProblem("application/vnd.openxmlformats-officedocument.presentationml.presentation", exampleDeck([{ title: "x" }]))).toBeNull();
    expect(signatureProblem("text/markdown", enc("# Report\n\nAll good."))).toBeNull();
    expect(signatureProblem("application/json", enc('{"ok":true}'))).toBeNull();
  });

  it("refuses a file that only claims to be a PDF, an image or an Office file", () => {
    expect(signatureProblem("application/pdf", enc("<html><script>alert(1)</script>"))).toMatch(/says it is a PDF/);
    expect(signatureProblem("image/png", enc("<svg onload=alert(1)>"))).toMatch(/PNG image/);
    expect(signatureProblem("image/jpeg", PNG)).toMatch(/JPEG/);
    expect(signatureProblem("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", enc("%PDF-1.4"))).toMatch(/Excel workbook/);
    expect(signatureProblem("application/pdf", new Uint8Array())).toMatch(/PDF/);
  });

  it("refuses binary bytes sent as text", () => {
    expect(signatureProblem("text/plain", new Uint8Array([72, 105, 0, 0, 1]))).toMatch(/binary data/);
    expect(signatureProblem("text/csv", enc("%PDF-1.7 pretending"))).toMatch(/binary file/);
    expect(signatureProblem("image/svg+xml", PNG)).toMatch(/binary/);
  });

  it("lets download-only types through: they are never rendered", () => {
    expect(signatureProblem("application/zip", enc("anything"))).toBeNull();
    expect(signatureProblem("application/octet-stream", new Uint8Array([0, 0, 0]))).toBeNull();
  });

  it("names what the first bytes look like", () => {
    expect(sniffBinary(enc("%PDF-1.7"))).toBe("pdf");
    expect(sniffBinary(PNG)).toBe("png");
    expect(sniffBinary(exampleWorkbook([{ name: "S", rows: [] }]))).toBe("zip");
    expect(sniffBinary(enc("plain"))).toBeNull();
  });
});
