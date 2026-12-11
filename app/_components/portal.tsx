"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Building2, Calculator, ChevronDown, CircleAlert, ClipboardList, Coins, FileSpreadsheet,
  LockKeyhole, RefreshCw, Search, Settings2, ShieldCheck, UserRound,
} from "lucide-react";
import ApplicationDialog from "./application-dialog";
import TelegramSetup from "./telegram-setup";
import type { Quote, QuoteInput } from "@/lib/insurance";
import type { Entry } from "@/lib/registry";

type Member = { email: string; name: string; role: "manager" | "lead"; builder: string; city: string; lead: string };
type Rate = { builder: string; city: string; manager: number; lead: number };
type Config = {
  user: Member | { email: string; name: string; role: "admin" };
  rate?: number | null; rates?: Rate[]; members?: Member[];
  registrySync?: { configured: boolean; updatedAt: number | null; rowCount: number | null };
};
type Page = "calc" | "registry" | "admin";
const commission = (premium: number, rate: number) => Math.round(premium * rate + Number.EPSILON) / 100;
const roles = { admin: "Администратор", manager: "Менеджер", lead: "РОП" };
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const money = (value: number | null | undefined) => value == null ? "—" : currency.format(value);
const amountFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const syncDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });
const demoRows: Entry[] = [
  { id: 1, month: "Ноябрь", client: "Учебная сделка 1062", status: "оплата", insurer: "Югория", coverage: "НСиБ", premium: 30530, managerCommission: 2289.75, leadCommission: 1526.50, city: "Екатеринбург", manager: "Тестовый менеджер", lead: "Тестовый РОП" },
  { id: 2, month: "Ноябрь", client: "Учебная сделка 1061", status: "оформлен", insurer: "ВСК", coverage: "НС", premium: 34561.2, managerCommission: 2592.09, leadCommission: 1728.06, city: "Екатеринбург", manager: "Тестовый менеджер", lead: "Тестовый РОП" },
  { id: 3, month: "Октябрь", client: "Учебная сделка 1060", status: "в работе", insurer: "АльфаСтрахование", coverage: "НСиБ", premium: null, managerCommission: null, leadCommission: null, city: "Екатеринбург", manager: "Тестовый менеджер", lead: "Тестовый РОП" },
  { id: 4, month: "Октябрь", client: "Учебная сделка 1059", status: "отказ", insurer: "", coverage: "", premium: 0, managerCommission: 0, leadCommission: 0, city: "Екатеринбург", manager: "Тестовый менеджер", lead: "Тестовый РОП" },
];
const emptyMember: Member = { email: "", name: "", role: "manager", builder: "", city: "", lead: "" };
const emptyRate = { builder: "", city: "", manager: "", lead: "" };

async function portalRequest<T = { ok: boolean }>(path = "", payload?: object) {
  const response = await fetch("/api/portal" + path, payload ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  } : { cache: "no-store" });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос.");
  return data;
}

function statusLabel(status: string) {
  const normalized = status.toLowerCase();
  if (normalized === "оплата") return "Полис оплачен";
  if (normalized === "оформлен" || normalized === "оформлена") return "Оформлен";
  if (normalized === "в работе") return "В работе";
  if (normalized === "отказ") return "Отказ";
  return status;
}

function statusClass(status: string) {
  return ({ "оплата": "paid", "оформлен": "issued", "оформлена": "issued", "отказ": "declined", "в работе": "working" })[status.toLowerCase()] || "neutral";
}

export default function Portal({ example, initialOffers, telegramConfigured }: { example: QuoteInput; initialOffers: Quote[]; telegramConfigured: boolean }) {
  const [page, setPage] = useState<Page>("calc");
  const [config, setConfig] = useState<Config | null>(null);
  const [profileError, setProfileError] = useState("");
  const [rateKey, setRateKey] = useState("");
  const [input, setInput] = useState({ amount: amountFormat.format(example.amount), months: String(example.months), age: String(example.age), sex: example.sex });
  const [quotes, setQuotes] = useState(initialOffers);
  const [calculation, setCalculation] = useState(example);
  const [telegramReady, setTelegramReady] = useState(telegramConfigured);
  const [application, setApplication] = useState<(Quote & { premium: number }) | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [formError, setFormError] = useState("");
  const [sort, setSort] = useState("source");
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [registryUpdatedAt, setRegistryUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [registryError, setRegistryError] = useState("");
  const [sample, setSample] = useState(false);
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("");
  const [status, setStatus] = useState("");
  const [recordPage, setRecordPage] = useState(0);
  const [memberDraft, setMemberDraft] = useState<Member>(emptyMember);
  const [rateDraft, setRateDraft] = useState(emptyRate);
  const [adminMessage, setAdminMessage] = useState({ text: "", error: false });
  const [memberMessage, setMemberMessage] = useState({ text: "", error: false });
  const [saving, setSaving] = useState(false);
  const [activationLink, setActivationLink] = useState("");
  const [registryToken, setRegistryToken] = useState("");

  const role = config?.user.role;
  const isAdmin = role === "admin";
  const paidRole = role === "lead" ? "lead" : "manager";
  const rate = isAdmin ? (rateKey === "" ? null : config?.rates?.[Number(rateKey)]?.manager) : config?.rate;

  async function loadProfile() {
    try { setConfig(await portalRequest<Config>()); setProfileError(""); }
    catch (error) { setProfileError((error as Error).message); }
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  async function refreshRegistry() {
    setLoading(true);
    setRegistryError("");
    try {
      const result = await portalRequest<{ rows: Entry[]; updatedAt: number }>("?view=registry");
      setRows(result.rows);
      setRegistryUpdatedAt(result.updatedAt);
      setRecordPage(0);
    }
    catch (error) { setRegistryError((error as Error).message); }
    finally { setLoading(false); }
  }

  function navigate(next: Page) {
    setPage(next);
    if (next === "admin") void loadProfile();
    if (next === "registry" && !sample && rows === null && !loading) void refreshRegistry();
  }

  async function submitQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(input.amount.replace(/\s/g, "").replace(",", "."));
    const months = Number(input.months);
    const age = Number(input.age);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100)) ||
      !Number.isInteger(months) || months < 1 || months > 120 ||
      !Number.isInteger(age) || age < 1 || age > 120) {
      setFormError("Проверьте сумму, срок в целых месяцах и возраст в полных годах.");
      return;
    }
    setFormError("");
    setCalculating(true);
    try {
      const result = await portalRequest<{ offers: Quote[] }>("", { action: "quote", amount, months, age, sex: input.sex });
      setQuotes(result.offers);
      setCalculation({ amount, months, age, sex: input.sex });
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setCalculating(false);
    }
  }

  const offers = [...quotes];
  if (sort === "cheap") offers.sort((a, b) => (a.premium ?? Infinity) - (b.premium ?? Infinity));
  const available = offers.filter(item => item.premium !== null).length;
  const data = sample ? demoRows : rows ?? [];
  const months = [...new Set(data.map(row => row.month).filter(Boolean))];
  const statuses = [...new Set(data.map(row => row.status))];
  const filtered = useMemo(() => {
    const records = sample ? demoRows : rows ?? [];
    const needle = query.trim().toLowerCase();
    return records.filter(row => (!month || row.month === month) && (!status || row.status === status) &&
      (!needle || [row.client, row.insurer, row.manager, row.city].some(value => value.toLowerCase().includes(needle))));
  }, [sample, rows, query, month, status]);
  const personCommission = (row: Entry) => paidRole === "lead" ? row.leadCommission : row.managerCommission;
  const summary = filtered.reduce((total, row) => ({
    premium: total.premium + (row.premium ?? 0), commission: total.commission + (personCommission(row) ?? 0),
    count: total.count + Number(personCommission(row) != null),
  }), { premium: 0, commission: 0, count: 0 });

  async function saveAdmin(payload: object, success: string, forMember = false) {
    const showMessage = forMember ? setMemberMessage : setAdminMessage;
    setSaving(true);
    showMessage({ text: "", error: false });
    try {
      await portalRequest("", payload);
      await loadProfile();
      setRows(null);
      showMessage({ text: success, error: false });
      return true;
    } catch (error) {
      showMessage({ text: (error as Error).message, error: true });
      return false;
    } finally { setSaving(false); }
  }

  async function logout() {
    try {
      const result = await fetch("/api/auth", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }),
      });
      if (!result.ok) throw new Error();
      window.location.replace("/");
    } catch {
      setProfileError("Не удалось выйти. Попробуйте ещё раз.");
    }
  }

  async function setUpRegistry() {
    if (config?.registrySync?.configured && !window.confirm("Заменить ключ синхронизации? Старый ключ перестанет работать.")) return;
    setSaving(true);
    setAdminMessage({ text: "", error: false });
    try {
      const { token } = await portalRequest<{ token: string }>("", { action: "createRegistryToken" });
      setRegistryToken(token);
      await loadProfile();
    } catch (error) {
      setAdminMessage({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function invite(email: string) {
    setActivationLink("");
    setMemberMessage({ text: "", error: false });
    setSaving(true);
    try {
      const { code } = await portalRequest<{ code: string }>("", { action: "inviteMember", email });
      const fragment = new URLSearchParams({ code, email });
      setActivationLink(window.location.origin + "/activate#" + fragment.toString());
    } catch (error) {
      setMemberMessage({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return <>
    <header className="topbar">
      <div className="topbar-inner">
        <button className="brand" onClick={() => navigate("calc")} aria-label="Сделка.РФ, калькулятор">
          <span className="brand-icon"><ShieldCheck size={22} /></span><span>Сделка<span className="brand-domain">.РФ</span></span>
        </button>
        <nav aria-label="Разделы">
          <button className={page === "calc" ? "selected" : ""} aria-current={page === "calc" ? "page" : undefined} onClick={() => navigate("calc")}><Calculator size={18} />Калькулятор</button>
          <button className={page === "registry" ? "selected" : ""} aria-current={page === "registry" ? "page" : undefined} onClick={() => navigate("registry")}><ClipboardList size={18} />Реестр</button>
          {isAdmin && <button className={page === "admin" ? "selected" : ""} aria-current={page === "admin" ? "page" : undefined} onClick={() => navigate("admin")}><Settings2 size={18} />Управление</button>}
        </nav>
        <div className="profile">
          <span className="avatar"><UserRound size={18} /></span>
          <span className="profile-text"><b>{role ? roles[role] : "Личный кабинет"}</b></span>
          <button type="button" className="text-button" onClick={logout}>Выйти</button>
        </div>
      </div>
    </header>

    <main className="shell">
      {profileError && <div className="notice warning" role="status"><LockKeyhole size={18} />{profileError}</div>}
      {page === "calc" && <>
        <section className="hero">
          <div><div className="hero-kicker"><ShieldCheck size={16} /> СТРАХОВАНИЕ РАССРОЧКИ</div>
            <h1>Калькулятор страхования</h1>
            <p>Предварительная стоимость полиса и комиссия по предложениям страховых.</p></div>
          <div className="hero-art" aria-hidden="true"><div className="hero-ring ring-one" /><div className="hero-ring ring-two" /><div className="hero-tile"><ShieldCheck size={92} strokeWidth={1.1} /></div></div>
        </section>
        <div className="workspace">
          <section className="panel input-panel" aria-labelledby="parameters">
            <div className="section-title"><span className="section-icon"><Calculator size={21} /></span><h2 id="parameters">Параметры расчёта</h2></div>
            <form onSubmit={submitQuote}>
              <label>Сумма рассрочки<div className="input-wrap"><input inputMode="decimal" value={input.amount} onChange={e => setInput({ ...input, amount: e.target.value })} onBlur={() => { const value = Number(input.amount.replace(/\s/g, "").replace(",", ".")); if (value > 0 && Number.isFinite(value)) setInput({ ...input, amount: amountFormat.format(value) }); }} required /><span>₽</span></div></label>
              <label>Срок рассрочки<div className="input-wrap"><input type="number" min="1" max="120" value={input.months} onChange={e => setInput({ ...input, months: e.target.value })} required /><span>мес.</span></div></label>
              <fieldset><legend>Пол клиента</legend><div className="segments">
                <label><input type="radio" name="sex" checked={input.sex === "male"} onChange={() => setInput({ ...input, sex: "male" })} /><span>Мужской</span></label>
                <label><input type="radio" name="sex" checked={input.sex === "female"} onChange={() => setInput({ ...input, sex: "female" })} /><span>Женский</span></label>
              </div></fieldset>
              <label>Возраст клиента<div className="input-wrap"><input type="number" min="1" max="120" value={input.age} onChange={e => setInput({ ...input, age: e.target.value })} required /><span>лет</span></div></label>
              {isAdmin && Boolean(config?.rates?.length) && <label>Ставка для расчёта<div className="select-wrap"><select aria-label="Ставка для расчёта" value={rateKey} onChange={e => setRateKey(e.target.value)}><option value="">Выберите застройщика</option>{config?.rates?.map((item, i) => <option key={i} value={i}>{item.builder} · {item.city}</option>)}</select><ChevronDown size={16} /></div></label>}
              {formError && <p className="error-text" role="alert">{formError}</p>}
              <button className="primary calculate" type="submit" disabled={calculating}><Calculator size={19} />{calculating ? "Считаем…" : "Рассчитать стоимость"}</button>
              <button className="text-button example-button" type="button" onClick={() => { setInput({ ...example, amount: amountFormat.format(example.amount), months: String(example.months), age: String(example.age) }); setQuotes(initialOffers); setCalculation(example); setFormError(""); }}>Подставить пример</button>
            </form>
          </section>

          <section className="panel results-panel" aria-labelledby="offers">
            <div className="result-heading">
              <div><h2 id="offers">Предложения страховых</h2><p aria-live="polite">{available} из {offers.length} вариантов рассчитано</p></div>
              <div className="select-wrap sort"><select aria-label="Сортировка" value={sort} onChange={e => setSort(e.target.value)}><option value="source">По страховой</option><option value="cheap">Сначала дешевле</option></select><ChevronDown size={16} /></div>
            </div>
            <div className="result-table table-scroll"><table aria-label="Предложения страховых">
              <thead><tr><th>Страховая и покрытие</th><th className="number">Стоимость полиса</th><th className="number">Предв. КВ</th></tr></thead>
              <tbody>{offers.map(offer => <tr key={offer.id}>
                <td><div className="insurer"><span aria-hidden="true" className={`insurer-icon ${offer.id.split("-")[0]}`}>{offer.insurer === "АльфаСтрахование" ? "А" : offer.insurer[0]}</span>
                  <div>{offer.premium == null ? <strong>{offer.insurer}</strong> :
                    <button type="button" className="offer-apply" aria-label={`Открыть заявку: ${offer.insurer}, ${offer.coverage}`}
                      onClick={() => { if (offer.premium != null) setApplication({ ...offer, premium: offer.premium }); }}>{offer.insurer}</button>}
                    <small>{offer.coverage}</small></div></div></td>
                <td className="number">{offer.premium == null ? <span className="unavailable">{offer.note}</span> : <strong className="premium">{money(offer.premium)}</strong>}</td>
                <td className="number">{offer.premium != null && rate != null ? <span className="commission">{money(commission(offer.premium, rate))}</span> : <span className="muted">—</span>}</td>
              </tr>)}</tbody>
            </table></div>
            <div className="result-note"><CircleAlert size={17} /><div>Расчёт предварительный. Итоговую стоимость подтверждает страховая.{rate != null ? <span> Ставка КВ {rate.toLocaleString("ru-RU")}%.</span> : <span> Ставка КВ {isAdmin && config?.rates?.length ? "появится после выбора застройщика" : "ещё не задана"}.</span>}</div></div>
          </section>
        </div>
      </>}

      {page === "registry" && <>
        <div className="page-heading"><div><h1>{role === "manager" ? "Мои страховки" : "Реестр страхования"}</h1><p>{!sample && registryUpdatedAt ? "Обновлено из Google Таблицы " + syncDate.format(registryUpdatedAt) : "Сделки, страховые премии и комиссии из Google Таблицы."}</p></div>
          <button className="secondary" disabled={loading} onClick={() => { setSample(false); setQuery(""); setMonth(""); setStatus(""); void refreshRegistry(); }}><RefreshCw size={17} />{loading ? "Загрузка…" : "Обновить реестр"}</button></div>
        {registryError && !sample && <div className="notice warning" role="status"><CircleAlert size={19} /><span>{registryError}{rows && " Показаны данные последнего успешного чтения."}</span><button className="text-button" onClick={() => { setSample(true); setRecordPage(0); setQuery(""); setStatus(""); setMonth(""); }}>Открыть демо</button></div>}
        {sample && <div className="notice" role="status"><FileSpreadsheet size={19} />Демонстрационные сделки. Данные клиентов не используются.</div>}
        <div className="metrics">
          <div className="panel metric"><span><ClipboardList size={18} /> Записей</span><strong>{filtered.length}</strong></div>
          <div className="panel metric"><span><ShieldCheck size={18} /> Страховая премия</span><strong>{money(summary.premium)}</strong></div>
          <div className="panel metric"><span><Coins size={18} /> {paidRole === "lead" ? "КВ РОП" : "КВ менеджера"}</span><strong>{money(summary.count ? summary.commission : null)}</strong></div>
        </div>
        <section className="panel registry-panel">
          <div className="filters">
            <label className="search-field"><Search size={18} /><input aria-label="Поиск по реестру" placeholder="Поиск по клиенту или страховой" value={query} onChange={e => { setQuery(e.target.value); setRecordPage(0); }} /></label>
            <div className="select-wrap"><select aria-label="Месяц" value={month} onChange={e => { setMonth(e.target.value); setRecordPage(0); }}><option value="">Все месяцы</option>{months.map(value => <option key={value}>{value}</option>)}</select><ChevronDown size={16} /></div>
            <div className="select-wrap"><select aria-label="Этап сделки" value={status} onChange={e => { setStatus(e.target.value); setRecordPage(0); }}><option value="">Все этапы</option>{statuses.map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}</select><ChevronDown size={16} /></div>
          </div>
          <div className="table-scroll"><table aria-label="Реестр страхования">
            <thead><tr><th>Клиент</th><th>Этап сделки</th><th>Страховая</th>{(isAdmin || role === "lead") && <th>Менеджер</th>}<th className="number">Премия</th>{isAdmin && <th className="number">КВ РОП</th>}<th className="number">{paidRole === "lead" ? "КВ РОП" : "КВ менеджера"}</th></tr></thead>
            <tbody>{filtered.slice(recordPage * 20, recordPage * 20 + 20).map(row => <tr key={row.id}><td><strong>{row.client}</strong><small>{[row.month, row.city].filter(Boolean).join(" · ")}</small></td><td><span className={`status ${statusClass(row.status)}`}>{statusLabel(row.status)}</span></td>
              <td>{row.insurer && row.insurer !== "отказ" ? row.insurer : "—"}<small>{row.coverage && row.coverage !== "отказ" ? row.coverage : ""}</small></td>
              {(isAdmin || role === "lead") && <td>{row.manager}</td>}<td className="number">{money(row.premium)}</td>{isAdmin && <td className="number">{money(row.leadCommission)}</td>}<td className="number"><b>{money(personCommission(row))}</b></td></tr>)}</tbody>
          </table></div>
          {!filtered.length && <p className="empty" role="status">{loading ? "Загружаем реестр…" : registryError && !sample ? "Реестр пока недоступен." : "По этим условиям записей нет."}</p>}
          {filtered.length > 20 && <div className="pagination"><span>{recordPage * 20 + 1}–{Math.min(recordPage * 20 + 20, filtered.length)} из {filtered.length}</span><button className="secondary" disabled={!recordPage} onClick={() => setRecordPage(recordPage - 1)}>Назад</button><button className="secondary" disabled={(recordPage + 1) * 20 >= filtered.length} onClick={() => setRecordPage(recordPage + 1)}>Далее</button></div>}
        </section>
      </>}

      {page === "admin" && isAdmin && <>
        <div className="page-heading"><div><h1>Управление</h1><p>Роли сотрудников и ставки КВ по застройщикам и регионам.</p></div></div>
        <section className="panel admin-panel registry-setup">
          <div className="section-title"><span className="section-icon"><FileSpreadsheet size={20} /></span><h2>Синхронизация с Google Таблицей</h2></div>
          <p>{config?.registrySync?.updatedAt
            ? "Последнее обновление " + syncDate.format(config.registrySync.updatedAt) + " · записей: " + config.registrySync.rowCount
            : config?.registrySync?.configured ? "Ожидаем первый запуск Apps Script." : "Создайте ключ для подключения Apps Script."}</p>
          <div className="sync-actions">
            <button type="button" className="secondary" onClick={() => void loadProfile()}><RefreshCw size={17} />Проверить статус</button>
            <button type="button" className="secondary" disabled={saving} onClick={() => void setUpRegistry()}>{config?.registrySync?.configured ? "Заменить ключ" : "Создать ключ синхронизации"}</button>
          </div>
          {registryToken && <div className="invite-result">
            <label htmlFor="registry-sync-key">Добавьте ключ в свойства проекта Apps Script под именем REGISTRY_SYNC_TOKEN</label>
            <input id="registry-sync-key" type="password" value={registryToken} readOnly onFocus={event => event.target.select()} />
            <button type="button" className="text-button" onClick={async () => {
              try { await navigator.clipboard.writeText(registryToken); setAdminMessage({ text: "Ключ скопирован.", error: false }); }
              catch { const input = document.getElementById("registry-sync-key") as HTMLInputElement | null; if (input) { input.type = "text"; input.focus(); } }
            }}>Скопировать ключ</button>
          </div>}
        </section>
        <TelegramSetup onConnected={() => setTelegramReady(true)} />
        {adminMessage.text && <div className={`notice ${adminMessage.error ? "warning" : ""}`} role="status">{adminMessage.text}</div>}
        <div className="admin-grid">
          <section className="panel admin-panel"><div className="section-title"><span className="section-icon"><Building2 size={21} /></span><h2>Ставки КВ</h2></div>
            <form onSubmit={async e => { e.preventDefault(); if (await saveAdmin({ ...rateDraft, action: "saveRate", manager: Number(rateDraft.manager), lead: Number(rateDraft.lead) }, "Ставки сохранены.")) setRateDraft(emptyRate); }}>
              <div className="form-grid">{(["builder", "city", "manager", "lead"] as const).map(field => <label key={field}>{{ builder: "Застройщик", city: "Город / регион", manager: "КВ менеджера, %", lead: "КВ РОП, %" }[field]}<input value={rateDraft[field]} onChange={e => setRateDraft({ ...rateDraft, [field]: e.target.value })} type={field === "manager" || field === "lead" ? "number" : "text"} min={0} max={100} step="any" maxLength={160} required /></label>)}</div>
              <button className="primary" disabled={saving}>Сохранить ставки</button>
            </form>
            <ul className="admin-list">{config?.rates?.map(item => <li key={item.builder + "|" + item.city}><div><strong>{item.builder}</strong><small>{item.city} · менеджер {item.manager}% · РОП {item.lead}%</small></div><button className="text-button" onClick={() => setRateDraft({ ...item, manager: String(item.manager), lead: String(item.lead) })}>Изменить</button></li>)}</ul>
          </section>
          <section className="panel admin-panel"><div className="section-title"><span className="section-icon"><UserRound size={21} /></span><h2>Сотрудники</h2></div>
            <form onSubmit={async e => { e.preventDefault(); if (await saveAdmin({ ...memberDraft, action: "saveMember" }, "Права сотрудника сохранены.", true)) setMemberDraft(emptyMember); }}>
              <div className="form-grid">
                {(["email", "name", "builder", "city"] as const).map(field => <label key={field}>{{ email: "Рабочая почта", name: "ФИ как в реестре", builder: "Застройщик", city: "Город как в реестре" }[field]}<input type={field === "email" ? "email" : "text"} value={memberDraft[field]} onChange={e => setMemberDraft({ ...memberDraft, [field]: e.target.value })} maxLength={160} required /></label>)}
                <label>Роль<div className="select-wrap"><select value={memberDraft.role} onChange={e => setMemberDraft({ ...memberDraft, role: e.target.value as Member["role"] })}><option value="manager">Менеджер</option><option value="lead">РОП</option></select><ChevronDown size={16} /></div></label>
                {memberDraft.role === "manager" && <label>ФИ РОП как в реестре<input value={memberDraft.lead} onChange={e => setMemberDraft({ ...memberDraft, lead: e.target.value })} maxLength={160} required /></label>}
              </div>
              <button className="primary" disabled={saving}>Сохранить доступ</button>
              {memberMessage.text && <div className={`notice ${memberMessage.error ? "warning" : ""}`} role={memberMessage.error ? "alert" : "status"}>{memberMessage.text}</div>}
            </form>
            {activationLink && <div className="invite-result">
              <label htmlFor="activation-link">Ссылка для сотрудника действует 24 часа</label>
              <input id="activation-link" value={activationLink} readOnly onFocus={event => event.target.select()} />
              <button className="text-button" type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(activationLink); setMemberMessage({ text: "Ссылка скопирована.", error: false }); }
                catch { document.getElementById("activation-link")?.focus(); }
              }}>Скопировать ссылку</button>
            </div>}
            <ul className="admin-list">{config?.members?.map(item => <li key={item.email}><div><strong>{item.name} · {roles[item.role]}</strong><small>{item.email} · {item.builder} · {item.city}</small></div><div className="admin-actions"><button className="text-button" disabled={saving} onClick={() => void invite(item.email)}>Создать ссылку для входа</button><button className="text-button" onClick={() => setMemberDraft(item)}>Изменить</button><button className="text-button revoke" disabled={saving} onClick={() => { if (window.confirm(`Отозвать доступ ${item.email}?`)) void saveAdmin({ action: "removeMember", email: item.email }, "Доступ отозван.", true); }}>Отозвать</button></div></li>)}</ul>
          </section>
        </div>
      </>}
      {application && <ApplicationDialog offer={application} calculation={calculation} configured={telegramReady} close={() => setApplication(null)} />}
      <footer className="footer"><span>Сделка.РФ</span><span>Страхование рассрочки</span></footer>
    </main>
  </>;
}
