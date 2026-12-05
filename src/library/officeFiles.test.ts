import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { exampleDocument, exampleWorkbook, readDocument, readWorkbook, serialDate, storedZip, xmlDecode, zipEntries, zipRead } from "./officeFiles";

describe("Office file previews", () => {
  it("reads every sheet of a real workbook, with numbers kept as numbers", async () => {
    const wb = await readWorkbook(exampleWorkbook([{ name: "Checks", rows: [["Check", "Score"], ["Uptime", 99.5], ["Pages <ok> & fast", 12]] }, { name: "Notes", rows: [["Note"]] }]));
    expect(wb.sheets.map((s) => s.name)).toEqual(["Checks", "Notes"]);
    const rows = wb.sheets[0].rows;
    expect(rows[0].map((c) => c.text)).toEqual(["Check", "Score"]);
    expect(rows[1][1]).toMatchObject({ text: "99.5", num: 99.5 });
    expect(rows[2][0].text).toBe("Pages <ok> & fast");
  });

  it("reads shared strings, dates, percentages and marks formulas without running them", async () => {
    const zip = storedZip({
      "xl/workbook.xml": `<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst><si><t>Name</t></si><si><r><t>Rich </t></r><r><t>text</t></r></si></sst>`,
      "xl/styles.xml": `<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/></cellXfs></styleSheet>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="A3" s="1"><v>46360</v></c><c r="B3" s="2"><v>0.255</v></c><c r="C3"><f>SUM(A1:A2)</f><v>7</v></c></row></sheetData></worksheet>`,
    });
    const s = (await readWorkbook(zip)).sheets[0];
    expect(s.rows[0].map((c) => c.text)).toEqual(["Name", "", "Rich text"]);
    expect(s.rows[1]).toEqual([]);
    expect(s.rows[2][0].text).toBe("2026-12-04");
    expect(s.rows[2][1].text).toBe("25.5%");
    expect(s.rows[2][2]).toMatchObject({ text: "7", formula: true });
  });

  it("inflates compressed parts with the browser's own stream", async () => {
    const data = new TextEncoder().encode("hello ".repeat(200));
    const comp = deflateRawSync(data);
    const zip = storedZip({ "a.txt": "x" });
    const entries = zipEntries(zip);
    // Rebuild one entry as method 8 by hand.
    const name = new TextEncoder().encode("a.txt");
    const local = new Uint8Array(30 + name.length + comp.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(8, 8, true);
    dv.setUint32(18, comp.length, true);
    dv.setUint32(22, data.length, true);
    dv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(comp, 30 + name.length);
    const out = await zipRead(local, { ...entries[0], method: 8, compressedSize: comp.length, size: data.length, offset: 0 });
    expect(new TextDecoder().decode(out)).toBe("hello ".repeat(200));
  });

  it("rejects files that aren't ZIPs or aren't the right kind", async () => {
    expect(() => zipEntries(new TextEncoder().encode("not a zip"))).toThrow(/readable Office file/);
    await expect(readWorkbook(storedZip({ "word/document.xml": "<w:document/>" }))).rejects.toThrow(/Excel workbook/);
    await expect(readDocument(storedZip({ "xl/workbook.xml": "<workbook/>" }))).rejects.toThrow(/Word document/);
  });

  it("reads a Word document's headings, paragraphs, bold runs and tables in order", async () => {
    const { blocks } = await readDocument(exampleDocument([{ h: 1, text: "Weekly report" }, { p: "All checks passed.", bold: true }, { table: [["Check", "Result"], ["Uptime", "OK"]] }, { p: "Next: <script>alert(1)</script>" }]));
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "table", "paragraph"]);
    expect(blocks[0]).toMatchObject({ kind: "heading", level: 1 });
    expect(blocks[1].kind === "paragraph" && blocks[1].runs[0].bold).toBe(true);
    expect(blocks[2].kind === "table" && blocks[2].rows[1]).toEqual(["Uptime", "OK"]);
    // Markup inside the text stays text.
    expect(blocks[3].kind === "paragraph" && blocks[3].runs[0].text).toBe("Next: <script>alert(1)</script>");
  });

  it("decodes entities and Excel serial dates", () => {
    expect(xmlDecode("a &amp; b &lt;c&gt; &#65;&#x42; &#0;")).toBe("a & b <c> AB ");
    expect(serialDate(45658)).toBe("2025-01-01");
    expect(serialDate(45658.5)).toBe("2025-01-01 12:00");
  });
});
