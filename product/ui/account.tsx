import { useState, useEffect, type ReactNode, type FormEvent } from "react";
import { screenSignup } from "./breach.ts";
import { Brand } from "./brand.tsx";
import { createClient, type Session } from "@supabase/supabase-js";
import {
  Users,
  Plus,
  LogOut,
  ArrowRight,
  Settings,
  ChevronLeft,
  ShieldCheck,
} from "lucide-react";
import type { Plans, Plan, Role } from "../server/cloud/db.ts";
import "./account.css";
const meta = document.querySelector<HTMLMetaElement>(
  'meta[name="neural-cloud"]',
);
const pub = meta ? JSON.parse(atob(meta.content)) : null;
export const auth = pub
  ? createClient(pub.url, pub.key, { auth: { storage: sessionStorage } }).auth
  : null;
type WS = { name: string; id: string; plan: Plan };
type Detail = {
  plans: Plans;
  list: WS[];
  members: Record<string, { email: string; role: Role }>;
  usage: Record<string, number>;
  trial: string;
  paid?: string;
  provider: string;
  model: string;
  models: string[];
  role: Role;
  paired: boolean;
  checkout: boolean;
  managedActive: boolean;
  memberTokens: number;
  managedProvider?: "groq-free" | "cloudflare-free";
  managed: {
    tokens: number;
    nanos: number;
    input: number;
    output: number;
    cached: number;
    reserved: number;
    reservedNanos: number;
    uncertain: number;
  };
};
export type Access = {
  token: string;
  wid: string;
  name: string;
  role: string;
  settings: () => void;
};
export function Account({ children }: { children: (a: Access) => ReactNode }) {
  const [session, set] = useState<Session | null>(null),
    [signup, toggle] = useState(false),
    [busy, wait] = useState(false),
    [msg, say] = useState("");
  useEffect(() => {
    const listener = auth!.onAuthStateChange((_, s) => {
      set(s);
      if (!s) {
        toggle(false);
        say("");
      }
    });
    return () => listener.data.subscription.unsubscribe();
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    say("");
    const form = new FormData(e.currentTarget);
    const input = {
      email: String(form.get("email")),
      password: String(form.get("password")),
    };
    try {
      if (signup) await screenSignup(input.password);
      const r = signup
        ? await auth!.signUp(input)
        : await auth!.signInWithPassword(input);
      if (r.error) throw r.error;
      if (!r.data.session)
        say("Check your email to confirm your account, then sign in.");
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!session)
    return (
      <main className="cloud login">
        <section className="pad">
          <Brand />
          <h1>{signup ? "Create account" : "Sign in"}</h1>
          <p>Access your company knowledge and agent workspace.</p>
          <form onSubmit={login}>
            <label>
              Work email
              <input type="email" name="email" required autoComplete="email" />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                minLength={signup ? 12 : 1}
                required
                autoComplete={signup ? "new-password" : "current-password"}
              />
            </label>
            {signup && (
              <small>
                On signup, a five-character hash prefix is checked with Pwned
                Passwords. Your password stays out of that check.
              </small>
            )}
            {msg && <p role="alert">{msg}</p>}
            <button className="primary" disabled={busy}>
              {signup ? "Create account" : "Sign in"}
              <ArrowRight />
            </button>
          </form>
          <button
            className="link"
            onClick={() => {
              toggle(!signup);
              say("");
            }}
          >
            {signup ? "Already registered? Sign in" : "Create an account"}
          </button>
        </section>
      </main>
    );
  return (
    <Spaces key={session.user.id} session={session}>
      {children}
    </Spaces>
  );
}
function Spaces({
  session,
  children,
}: {
  session: Session;
  children: (a: Access) => ReactNode;
}) {
  const [data, set] = useState<Detail>(),
    [wid, select] = useState(""),
    [settings, open] = useState(false),
    [msg, say] = useState(""),
    [code, display] = useState(""),
    [busy, wait] = useState(false),
    [provider, choose] = useState("managed");
  const token = session.access_token;
  async function api(id: string, body?: unknown) {
    const r = await fetch("/api/account", {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "X-Workspace": id,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const value = await r.json();
    if (!r.ok) throw Error(value.error);
    return value;
  }
  async function load(id: string, view = false) {
    say("");
    display("");
    wait(true);
    try {
      const d: Detail = await api(id);
      set(d);
      select(id);
      choose(d.provider || "managed");
      open(view);
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load("");
  }, []);
  async function act(body: unknown, stay = true) {
    wait(true);
    say("");
    display("");
    try {
      const r = await api(wid, body);
      if (r.url) {
        location.assign(r.url);
        return;
      }
      await load(r.id, stay);
      if (r.code) display(r.code);
      else if (stay) say("Saved.");
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const form =
    (submit: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      submit(new FormData(e.currentTarget));
      e.currentTarget.reset();
    };
  const current = data?.list.find((s) => s.id === wid);
  if (data && current && !settings)
    return children({
      token,
      wid,
      name: current.name,
      role: data.role,
      settings: () => {
        open(true);
        void load(wid, true);
      },
    });
  const admin = data?.role === "admin" || data?.role === "owner";
  const plan = data && current && data.plans[current.plan];
  const usd = (nanos: number) =>
    nanos > 0 && nanos < 1000000
      ? "< $0.001"
      : "$" +
        (nanos / 1e9).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 4,
        });
  return (
    <main className="cloud directory">
      <div className="bar">
        <Brand />
        <button onClick={() => auth!.signOut({ scope: "local" })}>
          <LogOut />
          Sign out
        </button>
      </div>
      <div className="bar intro">
        <h1>{current ? current.name : "Your workspaces"}</h1>
        {wid && (
          <button onClick={() => open(false)}>
            <ChevronLeft />
            Back to Brain
          </button>
        )}
      </div>
      <p>{session.user.email}</p>
      {msg && (
        <p role="status" className="notice">
          {msg}
        </p>
      )}
      {code && (
        <section className="pad">
          <h3>Copy this private code now</h3>
          <pre>{code}</pre>
          <p>
            Share an invitation only with its intended recipient. Store
            connector tokens in a local secret manager.
          </p>
        </section>
      )}
      <fieldset disabled={busy}>
        {current && data && plan ? (
          <>
            <div className="bar intro">
              <button onClick={() => load("")}>
                <Users />
                Switch workspace
              </button>
              <span className="badge green">{data.role}</span>
            </div>
            <section className="pad">
              <div className="bar">
                <h2>Billing & usage</h2>
                <span className="badge">Test mode only</span>
              </div>
              <h3>
                {current.plan === "team" ? "Team" : "Individual"} · $
                {(plan.cents / 100).toFixed(2)} / month
              </h3>
              <p>
                {Object.keys(data.members).length} / {plan.seats} seats ·{" "}
                {data.paid ? "Test access" : "Trial"} through{" "}
                {new Date(data.paid || data.trial).toLocaleDateString()}
              </p>
              {(["ai", "runs"] as const).map((k) => (
                <label key={k}>
                  {k === "ai" ? "AI attempts" : "Agent runs"} this month ·{" "}
                  {data.usage[k] || 0} / {plan[k]}
                  <progress value={data.usage[k] || 0} max={plan[k]} />
                </label>
              ))}
              {plan.seats > 1 && (
                <label>
                  Your team usage · {data.memberTokens.toLocaleString()} /{" "}
                  {plan.memberTokens.toLocaleString()} tokens
                  <progress
                    value={data.memberTokens}
                    max={plan.memberTokens || 1}
                  />
                </label>
              )}
              <label>
                Managed tokens · {data.managed.tokens.toLocaleString()} /{" "}
                {plan.tokens.toLocaleString()}
                <progress value={data.managed.tokens} max={plan.tokens || 1} />
              </label>
              <label>
                Managed AI cost · {usd(data.managed.nanos)} /{" "}
                {usd(data.managedProvider ? 0 : plan.managedCents * 1e7)}
                <progress
                  value={data.managed.nanos}
                  max={plan.managedCents * 1e7 || 1}
                />
              </label>
              <p>
                {data.managed.input.toLocaleString()} input ·{" "}
                {data.managed.output.toLocaleString()} output tokens. Monthly
                limits reset on the first day of each month (UTC). Managed AI
                costs are included in your plan.
              </p>
              {data.managed.reserved > 0 && (
                <p role="status">
                  Includes {data.managed.reserved.toLocaleString()} tokens and{" "}
                  {usd(data.managed.reservedNanos)} reserved for pending or
                  unconfirmed requests.{" "}
                  {data.managed.uncertain > 0
                    ? "Unconfirmed usage stays reserved until reviewed."
                    : ""}
                </p>
              )}
              {data.role === "owner" &&
                (data.checkout ? (
                  <button onClick={() => act({ action: "checkout" })}>
                    Open Stripe test checkout
                  </button>
                ) : (
                  <p>Stripe test checkout is disabled.</p>
                ))}
            </section>
            <section className="pad">
              <h2>People</h2>
              {Object.entries(data.members).map(([id, m]) => (
                <div key={id} className="bar item">
                  <span>
                    {m.email} · {m.role}
                  </span>
                  {data.role === "owner" && m.role !== "owner" && (
                    <button
                      onClick={() => {
                        if (confirm("Remove this member?"))
                          void act({ action: "remove", user: id });
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {admin && current.plan === "team" && (
                <form
                  onSubmit={form(
                    (f) =>
                      void act({
                        action: "invite",
                        email: f.get("email"),
                        role: f.get("role"),
                      }),
                  )}
                >
                  <label>
                    Invite by email address
                    <input name="email" type="email" required />
                  </label>
                  <label>
                    Role
                    <select name="role">
                      <option value="member">Member</option>
                      {data.role === "owner" && (
                        <option value="admin">Admin</option>
                      )}
                    </select>
                  </label>
                  <button>Create invitation code</button>
                  <p>
                    Send the code privately. It expires in 48 hours and requires
                    the matching verified account.
                  </p>
                </form>
              )}
            </section>
            <section className="pad">
              <h2>AI provider</h2>
              <p>
                Active ·{" "}
                {data.provider === "managed"
                  ? "NeuralOS Managed AI"
                  : data.provider + " / " + data.model}
              </p>
              {(provider === "managed" || data.provider === "managed") && (
                <p>
                  {data.managedProvider === "cloudflare-free"
                    ? "Cloudflare Workers AI runs GPT-OSS 120B for skill drafts and 20B for evidence selection. Cloudflare receives the procedure text or task and selected excerpts. Both models share a daily limit. Choose offline rules to keep requests within NeuralOS."
                    : data.managedProvider === "groq-free"
                      ? "Groq Free runs GPT-OSS 120B for skill drafts and 20B for evidence selection. Groq receives the policy text or task and selected excerpts. Shared free limits apply. Choose offline rules to keep requests within NeuralOS."
                      : data.managedActive
                        ? "NeuralOS routes skill compilation and evidence selection automatically. Selected content goes to the managed provider."
                        : "Managed AI preview uses server-side rules and exact excerpts. Paid inference is off. No API key or installation is needed."}
                </p>
              )}
              {data.role === "owner" && (
                <>
                  <form
                    onSubmit={form(
                      (f) =>
                        void act({
                          action: "gateway",
                          config:
                            provider === "managed"
                              ? { provider }
                              : {
                                  provider,
                                  model: f.get("model") || "Rules",
                                  key: f.get("key") || undefined,
                                },
                        }),
                    )}
                  >
                    <label>
                      Provider
                      <select
                        aria-label="Provider"
                        value={provider}
                        onChange={(e) => choose(e.target.value)}
                      >
                        <option value="managed">
                          NeuralOS Managed AI · default
                        </option>
                        <option value="offline">Offline rules</option>
                        <option value="openai">OpenAI · your key</option>
                        <option value="ollama">
                          Ollama · outbound connector
                        </option>
                      </select>
                    </label>
                    {provider === "openai" && (
                      <>
                        <label>
                          Allowed model
                          <select name="model">
                            {data.models.map((m) => (
                              <option key={m}>{m}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Provider key
                          <input
                            name="key"
                            type="password"
                            autoComplete="off"
                            required
                            minLength={12}
                          />
                        </label>
                        <p>
                          Authorized evidence and compilation prompts will be
                          sent to this provider.
                        </p>
                      </>
                    )}
                    {provider === "ollama" && (
                      <label>
                        Local model name
                        <input
                          name="model"
                          defaultValue={
                            data.provider === "ollama"
                              ? data.model
                              : "qwen2.5-coder:7b"
                          }
                          required
                        />
                      </label>
                    )}
                    <button className="primary">
                      <ShieldCheck />
                      Save provider
                    </button>
                    <p>Changing settings revokes any paired connector.</p>
                  </form>
                  {data.provider === "ollama" && (
                    <div className="bar">
                      <button onClick={() => act({ action: "pair" })}>
                        {data.paired ? "Rotate" : "Create"} connector token
                      </button>
                      {data.paired && (
                        <button onClick={() => act({ action: "unpair" })}>
                          Disconnect
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        ) : (
          <>
            {data?.list.map((s) => (
              <button
                className="bar item"
                key={s.id}
                onClick={() => load(s.id)}
              >
                {s.name} · {s.plan}
                <ArrowRight />
              </button>
            ))}
            {data && (
              <div className="split">
                <section className="pad">
                  <h2>Create workspace</h2>
                  <p>14-day trial · no card required</p>
                  <p>
                    NeuralOS Managed AI {data.managedActive ? "" : "preview "}
                    included. No key or installation required.
                    {!data.managedActive &&
                      " Preview uses local rules. Paid inference is off."}
                  </p>
                  <form
                    onSubmit={form(
                      (f) =>
                        void act(
                          {
                            action: "create",
                            name: f.get("name"),
                            plan: f.get("plan"),
                          },
                          false,
                        ),
                    )}
                  >
                    <label>
                      Workspace name
                      <input name="name" required maxLength={80} />
                    </label>
                    <label>
                      Plan
                      <select name="plan">
                        {(["individual", "team"] as const).map((p) => (
                          <option key={p} value={p}>
                            {p} · {data.plans[p].seats}{" "}
                            {data.plans[p].seats === 1 ? "seat" : "seats"} · $
                            {data.plans[p].cents / 100}/mo
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className="primary">
                      <Plus />
                      Create workspace
                    </button>
                  </form>
                </section>
                <section className="pad">
                  <h2>Join a team</h2>
                  <form
                    onSubmit={form(
                      (f) =>
                        void act(
                          { action: "accept", code: f.get("code") },
                          false,
                        ),
                    )}
                  >
                    <label>
                      Invitation code
                      <input name="code" autoComplete="off" required />
                    </label>
                    <button>Join workspace</button>
                  </form>
                </section>
              </div>
            )}
          </>
        )}
      </fieldset>
    </main>
  );
}
