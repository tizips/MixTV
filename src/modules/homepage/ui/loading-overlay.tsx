"use client";

type LoadingOverlayProps = {
  isLoading: boolean;
};

export function LoadingOverlay({ isLoading }: LoadingOverlayProps) {
  if (!isLoading) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="liquid-glass-elevated flex flex-col items-center gap-4 rounded-2xl bg-surface px-8 py-7">
        <div className="h-16 w-16 animate-spin rounded-full border-4 border-default-200 border-t-accent" />
        <p className="text-lg font-medium text-foreground">加载中...</p>
      </div>
    </div>
  );
}
