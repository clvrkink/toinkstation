export function ToinkLogo({ className = 'h-10 w-auto shrink-0' }: { className?: string }) {
  return (
    <img
      src="/assets/aistudio/Screenshot_2026-12-08_210747_6507ddb7.png"
      alt="Toink Logo"
      className={`${className} object-contain rounded-lg bg-white`}
    />
  );
}
