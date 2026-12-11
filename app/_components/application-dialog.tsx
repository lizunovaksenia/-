"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Paperclip, Plus, Send, X } from "lucide-react";
import type { Quote, QuoteInput } from "@/lib/insurance";
import { clientFields, documentTypes, maxDocumentsBytes, maxFileBytes, maxFiles } from "@/lib/telegram-application";

const empty = { name: "", height: "", weight: "", workplace: "", position: "" };
const rubles = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" });

export default function ApplicationDialog({ offer, calculation, configured, close }: {
  offer: Quote & { premium: number }; calculation: QuoteInput; configured: boolean; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nextClient = useRef(1);
  const requestId = useRef("");
  const [clients, setClients] = useState([{ id: 0, ...empty }]);
  const [documents, setDocuments] = useState<File[]>([]);
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [uncertain, setUncertain] = useState(false);

  useEffect(() => { dialog.current?.showModal(); }, []);

  function addDocuments(event: ChangeEvent<HTMLInputElement>) {
    const added = Array.from(event.target.files ?? []);
    event.target.value = "";
    const files = [...documents, ...added];
    if (files.length > maxFiles || files.some(file => !file.size || file.size > maxFileBytes) ||
      files.reduce((size, file) => size + file.size, 0) > maxDocumentsBytes) {
      setError("До 9 документов. Максимум 10 МБ на файл и 15 МБ всего.");
      return;
    }
    setError("");
    setDocuments(files);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || busy || sent || uncertain) return;
    setBusy(true);
    setError("");
    requestId.current ||= crypto.randomUUID();
    const body = new FormData();
    body.set("id", requestId.current);
    body.set("due", date);
    body.set("offer", offer.id);
    for (const [key, value] of Object.entries(calculation)) body.set(key, String(value));
    body.set("clients", JSON.stringify(clients));
    documents.forEach(file => body.append("documents", file));
    try {
      const response = await fetch("/api/applications", { method: "POST", body });
      const result = await response.json() as { ok?: boolean; error?: string; uncertain?: boolean };
      if (result.uncertain) setUncertain(true);
      if (!response.ok || !result.ok) throw new Error(result.error || "Не удалось отправить заявку.");
      setSent(true);
    } catch (problem) {
      setError((problem as Error).message || "Не удалось отправить заявку.");
    } finally {
      setBusy(false);
    }
  }

  return <dialog className="application-dialog" ref={dialog} aria-labelledby="application-title" onClose={close}
    onCancel={event => { if (busy) event.preventDefault(); }}>
    <header className="application-heading">
      <div><h2 id="application-title">{sent ? "Заявка отправлена" : "Заявка на полис"}</h2>
        <p>{offer.insurer} · {offer.coverage} · {rubles.format(offer.premium)}</p></div>
      <button type="button" className="application-close" aria-label="Закрыть" disabled={busy} onClick={() => dialog.current?.close()}><X size={22} /></button>
    </header>
    {sent ? <div className="application-success" role="status">
      <p>Данные и приложенные документы отправлены в рабочий Telegram-чат.</p>
      <button className="primary" type="button" onClick={() => dialog.current?.close()}>Готово</button>
    </div> : <form onSubmit={submit}>
      {!configured && <p className="notice warning" role="status">Форма готова. Отправка станет доступна после подключения рабочего Telegram-чата.</p>}
      <label className="application-date"><span>Полис нужен к *</span>
        <input type="date" value={date} onChange={event => setDate(event.target.value)} required disabled={busy} />
      </label>
      {clients.map((client, index) => <fieldset className="application-client" key={client.id} disabled={busy}>
        <legend>Клиент {index + 1}</legend>
        <div className="application-client-grid">
          {clientFields.map(([key, label]) => <label key={key} className={key === "name" ? "application-name" : undefined}>
            <span>{label}{key === "name" && " *"}</span>
            <input type="text" inputMode={key === "height" || key === "weight" ? "decimal" : "text"}
              value={client[key]} onChange={event => setClients(clients.map(item => item.id === client.id ? { ...item, [key]: event.target.value } : item))}
              required={key === "name"} maxLength={160} />
          </label>)}
        </div>
        {clients.length > 1 && <button className="text-button" type="button"
          onClick={() => setClients(clients.filter(item => item.id !== client.id))}>Убрать клиента {index + 1}</button>}
      </fieldset>)}
      <div><button type="button" className="secondary" disabled={busy} onClick={() => setClients([...clients, { id: nextClient.current++, ...empty }])}><Plus size={16} />Добавить клиента</button></div>
      <div className="application-files">
        <label><Paperclip size={17} /> Документы
          <input type="file" accept={documentTypes} multiple disabled={busy} onChange={addDocuments} />
        </label>
        <small>PDF, изображения, Word. До 10 МБ на файл и 15 МБ всего.</small>
        {documents.length > 0 && <ul>{documents.map((file, index) => <li key={index}>
          <span>{file.name}</span><button type="button" className="text-button" disabled={busy} aria-label={`Убрать файл ${file.name}`}
            onClick={() => setDocuments(documents.filter((_, position) => position !== index))}><X size={17} /></button>
        </li>)}</ul>}
      </div>
      {error && <div className="notice warning" role="alert">{error}{uncertain && <p>Номер заявки {requestId.current}</p>}</div>}
      <div className="application-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => dialog.current?.close()}>Закрыть</button>
        <button type="submit" className="primary" disabled={busy || !configured || uncertain}><Send size={17} />{busy ? "Отправляем…" : "Отправить в Telegram"}</button>
      </div>
    </form>}
  </dialog>;
}
