"use client";

import { env } from "@/shared/env";

type WelcomeBannerProps = {
  userName?: string;
};

export function WelcomeBanner({ userName }: WelcomeBannerProps) {
  const greeting = userName
    ? `欢迎回来，${userName}`
    : `欢迎来到 ${env.NEXT_PUBLIC_SITE_NAME}`;

  return (
    <section className="liquid-glass-subtle mb-6 rounded-2xl bg-surface px-6 py-4">
      <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
        {greeting}
      </h1>
      <p className="mt-1 text-sm text-muted">探索精彩影视内容</p>
    </section>
  );
}
