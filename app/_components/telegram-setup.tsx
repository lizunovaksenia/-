"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Send } from "lucide-react";

type Group = { id: string; title: string };
type SavedChat = { chat: string; title: string };

export default function TelegramSetup({ onConnected }: { onConnected: () => void }) {
  const [saved, setSaved] = useState<SavedChat | null>(null);
  const [token, setToken] = useState("");
  const [chat, setChat] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/telegram-settings", { cache: "no-store" }).then(async response => {
      if (response.ok && active) setSaved((await response.json() as { chat: SavedChat | null }).chat);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function submit(action: "discover" | "connect", event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (!token.trim()) {
      setError(true);
      setMessage("Введите токен бота из BotFather.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/telegram-settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, token, chat }),
      });
      const data = await response.json() as { groups?: Group[]; chat?: SavedChat; error?: string };
      if (!response.ok) throw new Error(data.error || "Не удалось настроить Telegram.");
      setError(false);
      if (action === "discover") {
        const options = data.groups ?? [];
        setGroups(options);
        setMessage(options.length ? "Выберите рабочий чат из списка." : "Закрытых групп пока не видно. Добавьте бота в чат, отправьте команду для него в группе и повторите поиск.");
      } else if (data.chat) {
        setSaved(data.chat);
        setToken("");
        setChat("");
        setGroups([]);
        setEditing(false);
        setMessage("Telegram подключён.");
        onConnected();
      }
    } catch (problem) {
      setError(true);
      setMessage((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel admin-panel registry-setup">
    <div className="section-title"><span className="section-icon"><Send size={19} /></span><h2>Заявки в Telegram</h2></div>
    <p>{saved ? `Подключён чат «${saved.title}»` : "Подключите закрытый рабочий чат, чтобы принимать заявки и документы."}</p>
    {!editing ? <div className="sync-actions">
      <button className="secondary" type="button" onClick={() => { setEditing(true); setMessage(""); }}>{saved ? "Изменить подключение" : "Подключить Telegram"}</button>
    </div> : <form className="telegram-setup-form" onSubmit={event => void submit("connect", event)}>
      <label>Токен бота<input type="password" value={token} autoComplete="off" onChange={event => { setToken(event.target.value); setGroups([]); }} required maxLength={120} /></label>
      <div><button type="button" className="secondary" disabled={busy} onClick={() => void submit("discover")}>Найти чат бота</button></div>
      {groups.length > 0 && <label>Чаты бота<select value={groups.some(group => group.id === chat) ? chat : ""} onChange={event => setChat(event.target.value)}>
        <option value="">Выберите рабочую группу</option>{groups.map(group => <option key={group.id} value={group.id}>{group.title}</option>)}
      </select></label>}
      <label>ID группы<input type="text" value={chat} onChange={event => setChat(event.target.value)} required maxLength={20} placeholder="-100…" /></label>
      <div className="sync-actions">
        <button className="primary" disabled={busy}>Сохранить чат</button>
        <button className="secondary" type="button" disabled={busy} onClick={() => { setEditing(false); setToken(""); setGroups([]); setMessage(""); }}>Отмена</button>
      </div>
    </form>}
    {message && <div className={`notice telegram-status ${error ? "warning" : ""}`} role={error ? "alert" : "status"}>{message}</div>}
  </section>;
}
