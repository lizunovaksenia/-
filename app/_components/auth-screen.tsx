"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ShieldCheck, LockKeyhole } from "lucide-react";

export default function AuthScreen({ activation = false }: { activation?: boolean }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [ready, setReady] = useState(!activation);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!activation) return;
    const fields = new URLSearchParams(window.location.hash.slice(1));
    setEmail(fields.get("email") ?? "");
    setCode(fields.get("code") ?? "");
    setReady(true);
  }, [activation]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activation && password !== confirmation) {
      setError("Пароли должны совпадать.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: activation ? "activate" : "login", email, code, password }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Не удалось войти.");
      window.location.replace("/");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setPending(false);
    }
  }

  return <main className="auth-shell">
    <div className="brand auth-brand"><span className="brand-icon"><ShieldCheck size={22} /></span><span>Сделка<span className="brand-domain">.РФ</span></span></div>
    <section className="auth-card panel">
      <span className="section-icon"><LockKeyhole size={22} /></span>
      <h1>{activation ? "Установить пароль" : "Вход в личный кабинет"}</h1>
      <p className="auth-caption">{activation ? "Придумайте пароль для входа по почте." : "Страхование рассрочки"}</p>
      {activation && ready && !code ? <p className="error-text">Откройте ссылку для активации, выданную администратором.</p> :
        <form onSubmit={submit}>
          <label>Электронная почта<input autoComplete="username" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={160} required /></label>
          <label>{activation ? "Новый пароль" : "Пароль"}<input autoComplete={activation ? "new-password" : "current-password"} type="password" value={password} onChange={event => setPassword(event.target.value)} minLength={activation ? 12 : 1} maxLength={128} required />{activation && <small>Минимум 12 символов</small>}</label>
          {activation && <label>Повторите пароль<input autoComplete="new-password" type="password" value={confirmation} onChange={event => setConfirmation(event.target.value)} minLength={12} maxLength={128} required /></label>}
          {error && <p role="alert" className="error-text">{error}</p>}
          <button className="primary" disabled={pending || !ready}>{pending ? "Подождите…" : activation ? "Сохранить и войти" : "Войти"}</button>
        </form>}
      {activation && <a className="text-button" href="/">Вернуться ко входу</a>}
    </section>
  </main>;
}
