import type { ReactNode } from "react";

export function PageIntro({ eyebrow, title, description }: { eyebrow?: string; title: ReactNode; description?: ReactNode }) {
  return <div className="hm-intro">{eyebrow && <p className="hm-eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="hm-description">{description}</p>}</div>;
}
