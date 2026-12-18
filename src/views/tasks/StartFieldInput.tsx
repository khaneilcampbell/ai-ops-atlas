import { useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { DOCUMENT_ACCEPT } from "../../n8n/documentText";
import type { StartField } from "../../n8n/startable";
import { readDocumentFile } from "./documentFile";

/**
 * The control for one start field, shared by every form that starts an n8n workflow (the Task
 * Center, Run now and the building panels), so a field kind is drawn the same way everywhere.
 * The caller draws the field's label: a <label> around it, or a <div> when `groupField` is true.
 */
export const groupField = (f: StartField) => f.kind === "document" || (f.kind === "choice" && !!f.radio);

export function StartFieldInput({ field: f, value, onChange, label }: { field: StartField; value: string; onChange: (v: string) => void; label?: string }) {
  if (f.kind === "document") return <DocumentPicker field={f} value={value} onChange={onChange} />;
  if (f.kind === "textarea") return <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={4} maxLength={f.max} placeholder={f.placeholder} />;
  if (f.kind === "choice" && f.radio)
    return (
      <div className="start-radios" role="radiogroup" aria-label={label ?? f.label}>
        {f.options?.map((o) => (
          <label key={o.value} className="start-radio">
            <input type="radio" name={f.name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    );
  if (f.kind === "choice")
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {f.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  return (
    <input
      type={f.kind === "number" ? "number" : f.kind === "url" ? "url" : "text"}
      inputMode={f.kind === "number" ? "decimal" : undefined}
      min={f.kind === "number" ? f.min : undefined}
      max={f.kind === "number" ? f.maxValue : undefined}
      maxLength={f.kind === "number" ? undefined : f.max}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={f.placeholder}
    />
  );
}

/** A drop box that reads a PDF or Word file's text on the device. Only the text becomes the value. */
function DocumentPicker({ field: f, value, onChange }: { field: StartField; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; size: number; pages?: number } | null>(null);
  const [state, setState] = useState<{ reading: boolean; error: string | null }>({ reading: false, error: null });
  const [over, setOver] = useState(false);

  const take = async (picked: File | undefined) => {
    if (!picked) return;
    setState({ reading: true, error: null });
    const r = await readDocumentFile(picked, f.max ?? 12_000);
    if (r.ok) {
      setFile({ name: picked.name, size: picked.size, pages: r.pages });
      onChange(r.text);
      setState({ reading: false, error: null });
    } else {
      setFile(null);
      onChange("");
      setState({ reading: false, error: r.error });
    }
  };
  const clear = () => {
    setFile(null);
    onChange("");
    if (input.current) input.current.value = "";
  };

  return (
    <div className="start-doc">
      {value ? (
        <div className="start-doc-file">
          <span className="start-doc-ico" aria-hidden="true">
            {/\.docx$/i.test(file?.name ?? "") ? "DOC" : "PDF"}
          </span>
          <span className="start-doc-name">
            {file?.name ?? "Resume read earlier"}
            <small>
              {file ? `${Math.max(1, Math.round(file.size / 1024))} KB · ` : ""}
              {file?.pages ? `${file.pages} page${file.pages === 1 ? "" : "s"} · ` : ""}
              {value.length.toLocaleString("en-US")} characters read
            </small>
          </span>
          <button type="button" className="icon-btn" onClick={clear} aria-label={`Remove ${file?.name ?? "the resume"}`}>
            <Icon name="close" size={13} />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          className={`start-doc-drop${over ? " over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(e.dataTransfer.files[0]);
          }}
        >
          <b>{state.reading ? "Reading your file…" : "Drop your resume here or choose a file"}</b>
          <span>PDF or Word, up to 5 MB. Only its text is sent; the file stays on this device.</span>
        </label>
      )}
      <input id={id} ref={input} className="start-doc-input" type="file" accept={DOCUMENT_ACCEPT} aria-label={f.label} onChange={(e) => void take(e.target.files?.[0])} />
      {state.error && (
        <p className="task-error small" role="alert">
          {state.error}
        </p>
      )}
    </div>
  );
}
