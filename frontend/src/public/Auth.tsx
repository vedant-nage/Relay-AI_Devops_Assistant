import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Activity,
  ArrowRight,
  ChevronRight,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
} from "lucide-react";
import { Button, Input } from "./components/ui/primitives";
import { api } from "../api";

export type AuthMode =
  "login" | "register" | "forgot" | "resend" | "reset" | "verify";
export type AccountLink = { action: "reset" | "verify"; token: string };
const content: Record<AuthMode, [string, string, string]> = {
  login: [
    "Welcome back",
    "Sign in to your infrastructure workspace.",
    "Sign in",
  ],
  register: [
    "Create your account",
    "Start with your personal workspace. Share resources with your team when ready.",
    "Create account",
  ],
  forgot: [
    "Reset your password",
    "We'll send a reset link to your verified email.",
    "Send reset link",
  ],
  resend: [
    "Verify your email",
    "Request a new verification link.",
    "Send verification link",
  ],
  reset: [
    "Choose a new password",
    "Choose a password for your Relay account.",
    "Update password",
  ],
  verify: [
    "Complete account verification",
    "Choose your password to confirm ownership of this email.",
    "Verify and set password",
  ],
};
export function authSchema(mode: AuthMode, invite: boolean) {
  const link = mode === "reset" || mode === "verify";
  const request = mode === "forgot" || mode === "resend";
  return z
    .object({
      email: z.string().optional(),
      password: z.string().optional(),
      confirmPassword: z.string().optional(),
      currentPassword: z.string().optional(),
      invite: z.string().optional(),
    })
    .superRefine((v, ctx) => {
      const add = (path: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [path], message });
      if (
        !link &&
        (!v.email ||
          v.email.length > 180 ||
          !/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(v.email) ||
          /[,;"]/.test(v.email))
      )
        add("email", "Enter a valid email.");
      if (
        !request &&
        (!v.password || v.password.length < 10 || v.password.length > 256)
      )
        add("password", "Use 10–256 characters.");
      if (link && v.confirmPassword !== v.password)
        add("confirmPassword", "Passwords do not match.");
      if (
        mode === "verify" &&
        v.currentPassword &&
        v.currentPassword.length > 256
      )
        add("currentPassword", "Use at most 256 characters.");
      if (mode === "register" && invite && !v.invite)
        add("invite", "Enter your invitation code.");
    });
}
type Fields = z.infer<ReturnType<typeof authSchema>>;
type Props = {
  mode: AuthMode;
  session: { invite?: boolean; demo?: boolean; emailEnabled?: boolean };
  accountLink: AccountLink | null;
  notice: string;
  onLogin: (user: any, registered: boolean) => void;
  onNotice: (value: string) => void;
  onAccountLinkDone: () => void;
};
export default function Auth({
  mode,
  session,
  accountLink,
  notice,
  onLogin,
  onNotice,
  onAccountLinkDone,
}: Props) {
  const nav = useNavigate(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [show, setShow] = useState(false);
  const [title, description, cta] = content[mode];
  const linkMode = mode === "verify" || mode === "reset",
    requestMode = mode === "forgot" || mode === "resend";
  const usableLink = !linkMode || accountLink?.action === mode;
  const form = useForm<Fields>({
    resolver: zodResolver(authSchema(mode, !!session.invite)),
    defaultValues: {
      email: "",
      password: "",
      confirmPassword: "",
      currentPassword: "",
      invite: "",
    },
  });
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = form;
  async function submit(action: string, data: Fields | Record<string, never>) {
    setError("");
    onNotice("");
    setBusy(true);
    try {
      const route =
        (
          {
            forgot: "forgot-password",
            resend: "resend-verification",
            reset: "reset-password",
            verify: "verify-email",
          } as Record<string, string>
        )[action] || action;
      // Do not submit hidden inputs or store credential fields anywhere.
      const v = data as Fields;
      const body =
        action === "demo"
          ? {}
          : linkMode
            ? {
                token: accountLink?.token,
                password: v.password,
                confirmPassword: v.confirmPassword,
                ...(mode === "verify"
                  ? { currentPassword: v.currentPassword }
                  : {}),
              }
            : requestMode
              ? { email: v.email }
              : {
                  email: v.email,
                  password: v.password,
                  ...(mode === "register" && session.invite
                    ? { invite: v.invite }
                    : {}),
                };
      const result = await api("auth/" + route, body);
      form.reset();
      if (result.pending || result.message) {
        if (linkMode) onAccountLinkDone();
        onNotice(result.message || "Check your email.");
        if (linkMode || result.pending) nav("/login", { replace: true });
      } else onLogin(result, action === "register");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function fieldError(name: keyof Fields) {
    return (
      errors[name]?.message && (
        <span className="form-error" role="alert">
          {errors[name]?.message}
        </span>
      )
    );
  }
  return (
    <main className="auth-layout">
      <section className="auth-main">
        <div className="auth-card">
          <Link to="/" className="back-link">
            <ChevronRight size={15} /> Back to home
          </Link>
          <h1>{title}</h1>
          <p>{description}</p>
          {!usableLink ? (
            <div className="verify-content">
              <p>
                Open the verification or password reset link from your email.
                The token must be valid and unused.
              </p>
              <Button asChild>
                <Link to="/login">Back to sign in</Link>
              </Button>
            </div>
          ) : (
            <form
              className="auth-form"
              onSubmit={handleSubmit((data) => submit(mode, data))}
              noValidate
            >
              {!linkMode && (
                <label>
                  Email
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    {...register("email")}
                  />
                  {fieldError("email")}
                </label>
              )}
              {!requestMode && (
                <label>
                  {linkMode ? "New password" : "Password"}
                  <div className="password-input">
                    <Input
                      type={show ? "text" : "password"}
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      placeholder="At least 10 characters"
                      {...register("password")}
                    />
                    <button
                      type="button"
                      aria-label={show ? "Hide password" : "Show password"}
                      onClick={() => setShow(!show)}
                    >
                      {show ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  {fieldError("password")}
                </label>
              )}
              {linkMode && (
                <label>
                  Confirm new password
                  <Input
                    type={show ? "text" : "password"}
                    autoComplete="new-password"
                    {...register("confirmPassword")}
                  />
                  {fieldError("confirmPassword")}
                </label>
              )}
              {mode === "verify" && (
                <label>
                  Existing password (if you previously used Relay)
                  <Input
                    type="password"
                    autoComplete="current-password"
                    {...register("currentPassword")}
                  />
                  {fieldError("currentPassword")}
                </label>
              )}
              {mode === "register" && session.invite && (
                <label>
                  Invitation code
                  <Input
                    type="password"
                    autoComplete="off"
                    aria-describedby="invite-help"
                    {...register("invite")}
                  />
                  <span id="invite-help" className="invite-help">
                    Private beta: request a code from your Relay administrator.
                    It is not sent automatically by email.
                  </span>
                  {fieldError("invite")}
                </label>
              )}
              {mode === "login" && (
                <Link className="forgot" to="/forgot">
                  Forgot password?
                </Link>
              )}
              {requestMode && !session.emailEnabled && (
                <p className="form-error">
                  Email delivery is not configured on this server.
                </p>
              )}
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <Button
                type="submit"
                disabled={busy || (requestMode && !session.emailEnabled)}
              >
                {busy ? "Please wait…" : cta}
                <ArrowRight size={16} />
              </Button>
              {mode === "login" && session.demo && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => submit("demo", {})}
                >
                  Explore server demo
                </Button>
              )}
            </form>
          )}
          {notice && (
            <p className="auth-success" role="status">
              {notice}
            </p>
          )}
          {mode === "login" ? (
            <>
              <p className="auth-switch">
                New to Relay? <Link to="/register">Create an account</Link>
              </p>
              {session.emailEnabled && (
                <p className="auth-switch">
                  <Link to="/resend">Resend verification email</Link>
                </p>
              )}
            </>
          ) : (
            <>
              {mode === "forgot" && session.emailEnabled && (
                <p className="auth-switch">
                  Haven't verified your email?{" "}
                  <Link to="/resend">Resend verification email</Link>
                </p>
              )}
              <p className="auth-switch">
                <Link to="/login">Back to sign in</Link>
              </p>
            </>
          )}
        </div>
      </section>
      <aside className="auth-side">
        <div className="auth-side-content">
          <span className="brandmark">
            <Activity size={25} />
          </span>
          <h2>
            Clarity when
            <br /> it matters most.
          </h2>
          <p>Monitor, investigate and recover from one workspace.</p>
          <div className="auth-incident">
            <div>
              <span className="feature-icon">
                <Activity size={22} />
              </span>
              <span>
                <b>Payment service</b>
                <small>Sample incident</small>
              </span>
              <span className="status warn">
                <i />
                Degraded
              </span>
            </div>
            <div className="auth-mini-line">
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
            <div className="auth-mini-event">
              <CheckCircle2 size={17} /> Related observation found
            </div>
            <div className="auth-mini-event">
              <ShieldCheck size={17} /> Approval required
            </div>
          </div>
        </div>
        <span className="auth-side-note">
          Illustrative incident · No live connection
        </span>
      </aside>
    </main>
  );
}
