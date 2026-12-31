import { useState } from "preact/hooks";
import type { TargetedEvent } from "preact";
import { toast } from "@/components/ui/sonner";
import { Fan, Lock, Loader2, LogIn, User } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: TargetedEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    try {
      await login(username.trim(), password);
      toast.success("Signed in");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-4">
      {/* soft radial glow behind the card */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            "radial-gradient(60rem 40rem at 50% -10%, hsl(var(--primary) / 0.14), transparent 60%), radial-gradient(40rem 30rem at 90% 110%, hsl(var(--success) / 0.10), transparent 60%)",
        }}
      />

      <Card className="relative w-full max-w-sm border-border/80 bg-card/90 backdrop-blur">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg">
            <Fan className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl">Greenhouse Fan Controller</CardTitle>
          <CardDescription>Sign in to the greenhouse dashboard</CardDescription>
        </CardHeader>

        <form onSubmit={submit}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="username"
                  autoComplete="username"
                  className="pl-9"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  className="pl-9"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={busy || !username || !password}>
              {busy ? <Loader2 className="animate-spin" /> : <LogIn />}
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </CardContent>

          <CardFooter className="flex-col gap-2 border-t pt-4 text-center">
            <p className="text-xs text-muted-foreground">
              Factory default is <span className="font-mono text-foreground">admin / admin</span>
            </p>
            <p className="text-[0.7rem] text-muted-foreground">
              Change it under <span className="text-foreground">Settings → Security</span>. Credentials are stored on
              the device in NVS.
            </p>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
