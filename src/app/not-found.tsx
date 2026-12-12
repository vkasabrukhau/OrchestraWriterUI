import { Logo } from "@/components/brand/Logo";
import { Aurora } from "@/components/brand/Aurora";
import { Button } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <main className="relative grid flex-1 place-items-center overflow-hidden">
      <Aurora subtle />
      <div className="fade-up relative z-10 px-6 text-center">
        <div className="mb-6 flex justify-center">
          <Logo compact />
        </div>
        <h1 className="text-xl font-medium tracking-tight text-ink">This page is resting</h1>
        <p className="mx-auto mb-7 mt-2 max-w-md text-sm text-ink-3">It may have been moved or deleted.</p>
        <Button href="/library" variant="primary">
          Back to your library
        </Button>
      </div>
    </main>
  );
}
