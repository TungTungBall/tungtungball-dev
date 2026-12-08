"use client";

import Image from "next/image";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import { signInWithGoogle, signOut } from "@/app/auth/actions";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GemTrail } from "@/components/healthmith/gem-trail";
import { PageIntro } from "@/components/healthmith/ui";
import googleG from "@/components/healthmith/assets/google-g.png";
import type { LoginPreviewState } from "@/lib/healthmith/login-preview";

const messages: Partial<Record<LoginPreviewState, { title: string; description: string }>> = {
  loading: { title: "Google에 연결하고 있어요", description: "계정 확인 화면으로 이동하고 있어요." },
  cancelled: { title: "로그인을 취소했어요", description: "준비되면 Google 계정으로 다시 시작해요." },
  error: { title: "Google에 연결하지 못했어요", description: "연결 상태를 확인하고 다시 시도해주세요." },
  expired: { title: "다시 로그인해주세요", description: "안전하게 이어가려면 계정을 다시 연결해주세요." },
  unavailable: { title: "로그인 기능을 준비하고 있어요", description: "잠시 후 다시 시도해 주세요." },
};

function GoogleButton({ disabled, loading }: { disabled: boolean; loading: boolean }) {
  const { pending } = useFormStatus();
  const busy = pending || loading;
  return <Button className="hm-google-button" type="submit" disabled={disabled || busy}>
    <Image src={googleG} width={20} height={20} alt="" />
    <span>{busy ? "Google 연결 중" : "Google로 계속하기"}</span>
    {busy && <LoaderCircle className="hm-login-spinner" size={17} aria-hidden="true" />}
  </Button>;
}

export function LoginView({ initialState: state, configured, signedIn, nextPath }: { initialState: LoginPreviewState; configured: boolean; signedIn: boolean; nextPath: string }) {
  const pending = state === "loading";
  const message = messages[state];

  return <div className="hm-login">
    <Link href="/" className="hm-text-link hm-login-back"><ArrowLeft size={14} aria-hidden="true" />홈으로</Link>
    <PageIntro title="헬스미스 로그인" description="푸시업과 스쿼트를 하면서 보석을 다듬어요." />
    <GemTrail />

    <section className="hm-login-connect" aria-labelledby="login-heading">
      <h2 id="login-heading">{signedIn ? "로그인되어 있어요" : "나의 여정으로 들어가기"}</h2>
      {signedIn && <p className="hm-description">이제 나에게 맞는 운동을 준비해요.</p>}
      {!signedIn && message && <div className={`hm-login-status ${state === "error" || state === "expired" ? "is-error" : ""}`} role={pending ? "status" : "alert"} aria-atomic="true">
        <strong>{message.title}</strong><p>{message.description}</p>
      </div>}
      {signedIn ? <>
        <Link className="hm-action" href={nextPath}>{nextPath === "/" ? "홈으로 가기" : "이어서 하기"}</Link>
        <form action={signOut}><Button variant="ghost" type="submit">로그아웃</Button></form>
      </> : <form action={signInWithGoogle}>
        <input type="hidden" name="next" value={nextPath} />
        <GoogleButton disabled={!configured} loading={pending} />
      </form>}
      {pending && <Link className="hm-text-link hm-login-cancel" href="/login">로그인 취소</Link>}
      <p className="hm-login-preview">비밀번호를 따로 만들지 않아요.</p>
    </section>
  </div>;
}
