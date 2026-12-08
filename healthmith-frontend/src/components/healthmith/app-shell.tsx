"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ChartColumn, House, Swords, UserRound, X } from "lucide-react";

/** 하단 탭은 어느 화면에서든 같은 네 개를 보여 준다. 토벌은 운동으로 모은 보석을 쓰는 게임으로 바로 간다. */
const tabs = [
  { href: "/", label: "홈", icon: House },
  { href: "/raid", label: "토벌", icon: Swords },
  { href: "/records", label: "기록", icon: ChartColumn },
  { href: "/profile", label: "프로필", icon: UserRound },
] as const;

/** 카메라를 쓰거나 로그인 중인 화면은 탭을 숨기고 상단에 나가기만 둔다. */
function isFocusRoute(pathname: string) {
  return pathname === "/login" || pathname === "/prepare" || pathname === "/workout" || pathname === "/workout/paused" || pathname === "/raid";
}

/** 하위 화면도 어느 탭에 속하는지 표시해 탭 강조가 사라지지 않게 한다. */
function activeTab(pathname: string): string | null {
  if (pathname === "/") return "/";
  if (pathname.startsWith("/raid")) return "/raid";
  if (pathname.startsWith("/records") || pathname.startsWith("/workout/complete")) return "/records";
  if (pathname.startsWith("/profile") || pathname.startsWith("/survey")) return "/profile";
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const focus = isFocusRoute(pathname);
  const dark = pathname === "/workout" || pathname === "/workout/paused";
  const login = pathname === "/login";
  const current = activeTab(pathname);

  return <div className={`hm-app ${dark ? "hm-dark" : ""}`}><div className={`hm-shell ${focus ? "is-focus" : "has-navigation"} ${login ? "has-login" : ""}`}>
    <a href="#main-content" className="hm-skip-link">본문으로 바로가기</a>
    <header className="hm-header">
      <Link href="/" className="hm-brand" aria-label="헬스미스 홈"><span className="hm-brand-mark" aria-hidden="true" />헬스미스</Link>
      {focus && !login && <Link href="/" className="hm-header-exit" aria-label="홈으로 나가기"><X size={18} aria-hidden="true" /><span>나가기</span></Link>}
    </header>
    <main id="main-content" className="hm-main">{children}</main>
    {!focus && <nav className="hm-bottom-nav" aria-label="주요 메뉴">{tabs.map(({ href, label, icon: Icon }) =>
      <Link key={href} href={href} aria-current={current === href ? "page" : undefined}><Icon size={20} strokeWidth={1.6} aria-hidden="true" /><span>{label}</span></Link>)}
    </nav>}
  </div></div>;
}
