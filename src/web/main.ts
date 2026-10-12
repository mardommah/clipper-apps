import { mount } from "svelte";
import type { SessionUser } from "$shared/types";
import Login from "./components/Login.svelte";
import "./app.css";

const target = document.getElementById("app")!;

// Session check before loading App: its clips store resumes job streams on import, which needs a session.
async function me(): Promise<{ user: SessionUser | null } | "signed-out" | "unreachable"> {
  try {
    const res = await fetch("/api/auth/me");
    if (res.status === 401) return "signed-out";
    return res.ok ? await res.json() : "unreachable";
  } catch {
    return "unreachable";
  }
}

me().then(async (session) => {
  if (typeof session === "string") return mount(Login, { target, props: { unreachable: session === "unreachable" } });
  const { default: App } = await import("./App.svelte");
  mount(App, { target, props: { user: session.user } });
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("/sw.js");
}
