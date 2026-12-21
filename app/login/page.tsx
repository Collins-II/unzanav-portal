import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireAccount } from "@/lib/server/auth";
import { HttpError } from "@/lib/server/http";
import { LoginForm } from "@/components/login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  let destination: string | null = null;
  try {
    const account = await requireAccount();
    destination = account.role === "lecturer" ? "/lecturer/inbox" : "/";
  }
  catch (error) { if (!(error instanceof HttpError && error.status === 401)) throw error; }
  if (destination) redirect(destination);
  return <Suspense><LoginForm /></Suspense>;
}
